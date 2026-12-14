// Open/close state for the design report window.

export const designReport = $state<{ open: boolean }>({ open: false });

export function openDesignReport() {
  designReport.open = true;
}

export function closeDesignReport() {
  designReport.open = false;
}
