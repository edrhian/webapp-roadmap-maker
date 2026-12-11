// Must be the first import of the viewer: it records the page exactly as it was delivered (before the viewer
// draws into it or applies a theme), so "Download HTML" can hand out the same file.
export const SOURCE = `<!doctype html>\n${document.documentElement.outerHTML}`;
