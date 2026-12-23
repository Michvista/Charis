/**
 * Ask Cloudinary for a picture at the size it is shown, in the best format the
 * browser supports. Links from anywhere else are returned unchanged.
 */
export function sized(url: string, width: number): string {
  const marker = '/image/upload/';
  if (!url.includes('res.cloudinary.com') || !url.includes(marker)) return url;
  return url.replace(marker, `${marker}f_auto,q_auto,c_limit,w_${width}/`);
}
