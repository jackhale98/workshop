import { toast } from '../app/store';

/** Download a backup file. */
export async function download(blob: Blob | null, name: string) {
  if (!blob) { toast('That save couldn’t be read.', 'bad'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup saved as a file. Keep it somewhere safe.', 'good');
}
export const fileName = (name: string, day: number) => `workshop-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}${day ? `-day${day}` : ''}.workshop`;
export const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
