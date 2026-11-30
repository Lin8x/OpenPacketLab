// Loose coupling between the Learn section and other features. The
// cheatsheet assigns these when it loads; lesson links to it render only
// when they are set and the entry exists.
export const crossLinks: {
  openCheatsheet: null | ((entryId: string) => void);
  cheatsheetHas: null | ((entryId: string) => boolean);
} = { openCheatsheet: null, cheatsheetHas: null };
