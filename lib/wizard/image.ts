export function fileToResizedDataUrl(file: File, maxSide = 900, maxLength?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');

      if (!context) {
        reject(new Error('Your browser could not process this image.'));
        return;
      }

      let side = maxSide;
      let quality = 0.88;
      let dataUrl = '';
      while (side >= 48) {
        const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (!maxLength || dataUrl.length <= maxLength) {
          resolve(dataUrl);
          return;
        }
        side = Math.floor(side * 0.75);
        quality = Math.max(0.35, quality - 0.08);
      }

      reject(new Error('This image is too detailed for the live demo. Use a smaller image or paste an HTTPS image link.'));
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('This file could not be read as an image.'));
    };

    image.src = objectUrl;
  });
}
