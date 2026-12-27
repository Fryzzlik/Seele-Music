// Картинка группы: человек выбирает файл и часть фото, получается квадратный JPEG 320×320.
// Возвращает data-ссылку или null, если передумал.
import {cropImage} from './crop.js?v=2';

const side = 320, limit = 56000;
function chooseFile() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    const finish = file => { input.remove(); resolve(file || null); };
    input.addEventListener('change', () => finish(input.files[0]), {once: true});
    input.addEventListener('cancel', () => finish(null), {once: true});
    // Поле лежит на странице, иначе некоторые телефоны не присылают выбранный файл.
    document.body.append(input);
    input.click();
  });
}
export async function pickGroupPhoto() {
  const file = await chooseFile();
  if (!file) return null;
  if (file.size > 12 * 1024 * 1024 || file.type && !file.type.startsWith('image/')) throw new Error('invalid_photo');
  const url = URL.createObjectURL(file), dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth) throw new Error('invalid_photo');
    document.body.append(dialog);
    dialog.showModal();
    const area = await cropImage(dialog, image, {ratio: 1, round: true, title: 'Выбери часть фото', note: 'Двигай фото и приближай. В аватарке останется то, что в круге.'});
    if (!area) return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, side, side);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, side, side);
    for (const quality of [.84, .72, .6, .45, .3]) {
      const photo = canvas.toDataURL('image/jpeg', quality);
      if (photo.length <= limit) return photo;
    }
    throw new Error('invalid_photo');
  } finally {
    URL.revokeObjectURL(url);
    if (dialog.open) dialog.close();
    dialog.remove();
  }
}
