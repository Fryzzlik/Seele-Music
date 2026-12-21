package fm.volna.player;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Расшифровка уведомлений Web Push (RFC 8291). Без Android-классов, чтобы проверять на компьютере. */
final class SeelePushCrypto {
    private SeelePushCrypto() {}

    /** Закрытый ключ, открытый ключ (p256dh) и секрет (auth). */
    static String[] newKeys() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        ECPoint point = ((ECPublicKey) pair.getPublic()).getW();
        byte[] auth = new byte[16];
        new SecureRandom().nextBytes(auth);
        Base64.Encoder text = Base64.getUrlEncoder().withoutPadding();
        return new String[]{text.encodeToString(pair.getPrivate().getEncoded()),
            text.encodeToString(join(new byte[]{4}, fixed(point.getAffineX()), fixed(point.getAffineY()))), text.encodeToString(auth)};
    }

    static String open(byte[] sealed, String privateKey, String publicKey, String auth) throws Exception {
        if (sealed.length < 86 + 17 || sealed.length > 8192 || sealed[20] != 65 || sealed[21] != 4)
            throw new IllegalArgumentException("Unexpected push message");
        Base64.Decoder bytes = Base64.getUrlDecoder();
        byte[] salt = Arrays.copyOf(sealed, 16), theirs = Arrays.copyOfRange(sealed, 21, 86);
        KeyFactory factory = KeyFactory.getInstance("EC");
        PrivateKey mine = factory.generatePrivate(new PKCS8EncodedKeySpec(bytes.decode(privateKey)));
        AlgorithmParameters curve = AlgorithmParameters.getInstance("EC");
        curve.init(new ECGenParameterSpec("secp256r1"));
        PublicKey sender = factory.generatePublic(new ECPublicKeySpec(new ECPoint(
            new BigInteger(1, Arrays.copyOfRange(theirs, 1, 33)), new BigInteger(1, Arrays.copyOfRange(theirs, 33, 65))),
            curve.getParameterSpec(ECParameterSpec.class)));
        KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
        agreement.init(mine);
        agreement.doPhase(sender, true);
        byte[] secret = derive(agreement.generateSecret(), bytes.decode(auth),
            join(ascii("WebPush: info\0"), bytes.decode(publicKey), theirs), 32);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(derive(secret, salt, ascii("Content-Encoding: aes128gcm\0"), 16), "AES"),
            new GCMParameterSpec(128, derive(secret, salt, ascii("Content-Encoding: nonce\0"), 12)));
        byte[] plain = cipher.doFinal(sealed, 86, sealed.length - 86);
        int end = plain.length - 1;
        while (end >= 0 && plain[end] == 0) end--;
        if (end < 0 || plain[end] != 2) throw new IllegalArgumentException("Unexpected push padding");
        return new String(plain, 0, end, StandardCharsets.UTF_8);
    }

    private static byte[] derive(byte[] secret, byte[] salt, byte[] info, int length) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(salt, "HmacSHA256"));
        mac.init(new SecretKeySpec(mac.doFinal(secret), "HmacSHA256"));
        mac.update(info);
        return Arrays.copyOf(mac.doFinal(new byte[]{1}), length);
    }
    private static byte[] ascii(String text) { return text.getBytes(StandardCharsets.US_ASCII); }
    private static byte[] fixed(BigInteger number) {
        byte[] raw = number.toByteArray(), out = new byte[32];
        int size = Math.min(raw.length, 32);
        System.arraycopy(raw, raw.length - size, out, 32 - size, size);
        return out;
    }
    private static byte[] join(byte[]... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] part : parts) out.write(part, 0, part.length);
        return out.toByteArray();
    }
}
