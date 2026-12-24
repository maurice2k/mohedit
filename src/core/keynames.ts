/** Texts are written with the names of a Mac keyboard. Elsewhere the same keys are Alt and Ctrl. */
export function keyNames(s: string, mac: boolean): string {
  const t = s.replace(/\bOption \(Alt\)/g, 'Option').replace(/\bCmd (?:\(Ctrl\)|or Ctrl)/g, 'Cmd').replace(/\bAlt\b/g, 'Option'); return mac ? t : t.replace(/\bOption\b/g, 'Alt').replace(/\bCmd\b/g, 'Ctrl');
}
/** A shortcut as menus write it: 'Shift+Cmd+S' is ⇧⌘S on a Mac and Ctrl+Shift+S elsewhere. */
export function shortcut(s: string, mac: boolean): string {
  const l = s.split('+'), k = l.pop()!, has = (x: string) => l.includes(x), enter = k === 'Enter'; return mac ? (has('Option') ? '⌥' : '') + (has('Shift') ? '⇧' : '') + (has('Cmd') ? '⌘' : '') + (enter ? '↵' : k) : [has('Cmd') && 'Ctrl', has('Option') && 'Alt', has('Shift') && 'Shift', k].filter(Boolean).join('+');
}
export const isMac = (platform: string) => /mac|iphone|ipad/i.test(platform);
