/** The colours of a picture that was made very small: red, green, blue and alpha of every pixel. */
function sampleColors(picture: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  // Otherwise thin letters could fall between the pixels.
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

/** True for covers, photos and dark slides. White paper with words is far above the limit. */
export function isDarkPicture(picture: CanvasImageSource): boolean {
  const colors = sampleColors(picture, 16, 16);
  // This includes the alpha values, which are always 255 here. The limit takes that into account.
  const average = colors.reduce((sum, value) => sum + value, 0) / colors.length;
  return average < 176;
}

/** True when there is nothing to see: the picture has one colour, or the browser could not draw it. */
export function isEmptyPicture(picture: CanvasImageSource): boolean {
  const colors = sampleColors(picture, 100, 150).filter((_, index) => index % 4 !== 3);
  const [first] = colors;
  return colors.every((value) => Math.abs(value - first) < 8);
}
