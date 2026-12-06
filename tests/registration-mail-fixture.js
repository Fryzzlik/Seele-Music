import assert from 'node:assert/strict';

export function registrationMailFixture(env) {
  Object.assign(env,{
    RESEND_API_KEY:'fake-mail-key-for-tests',
    SEELE_VERIFICATION_FROM:'Seele <signup@example.test>',
    SEELE_REGISTRATION_CODE_KEY:'fake-hmac-key-for-tests'
  });
  const inbox=new Map();
  const fetch=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    if(url!=='https://api.resend.com/emails')return fetch(url,options);
    const mail=JSON.parse(options.body);
    assert.equal(mail.from,env.SEELE_VERIFICATION_FROM);
    inbox.set(mail.to[0],mail.text.match(/\b\d{6}\b/)[0]);
    return Response.json({id:'test-delivery'});
  };
  return {
    inbox,
    async register(post,details) {
      const request=await post('/api/auth/register',details);
      assert.equal(request.status,202);
      const {challenge}=await request.json();
      return post('/api/auth/register',{...details,challenge,code:inbox.get(details.email.toLowerCase())});
    }
  };
}
