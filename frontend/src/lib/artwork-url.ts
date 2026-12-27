/** Search and home results come with small covers. Asks for one sharp enough to fill the screen. */
export function largeArtwork(url: string): string {
  return url
    .replace(/([=/-])w\d+-h\d+/, "$1w600-h600")
    .replace(/-150x150\./, "-500x500.")
    .replace(/\/(?:mq|sd|hq)default\.jpg/, "/hqdefault.jpg");
}
