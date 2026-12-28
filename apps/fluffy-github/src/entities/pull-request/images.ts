/** The address an image can be loaded from, by the address in the text. */
export type Images = Record<string, { src: string; width?: string }>;

/**
 * An uploaded image needs a login, but in the HTML GitHub makes of a text it has a signed address that
 * works for a few minutes. Images from other sites are there as GitHub's own copies, so nobody sees who looks.
 */
export function bodyImages(html: string): Images {
  const images: Images = {};
  for (const [tag] of html.matchAll(/<img\s[^>]*>/g)) {
    const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1].replace(/&amp;/g, "&");
    const src = attribute("src") ?? "";
    const upload = /^https:\/\/private-user-images\.githubusercontent\.com\/\d+\/\d+-([0-9a-f-]{36})/.exec(src)?.[1];
    const original = upload ? `https://github.com/user-attachments/assets/${upload}` : attribute("data-canonical-src");
    if (original) images[original] = { src, width: attribute("width") };
  }
  return images;
}
