import type { ReactElement } from 'react';

export type IconName =
  | 'select'
  | 'pan'
  | 'text'
  | 'note'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'image'
  | 'redact'
  | 'signature'
  | 'folder'
  | 'save'
  | 'saveAs'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitWidth'
  | 'fitPage'
  | 'rotate'
  | 'search'
  | 'sidebar'
  | 'pages'
  | 'metadata'
  | 'exportImage'
  | 'print'
  | 'undo'
  | 'redo'
  | 'trash'
  | 'duplicate'
  | 'close'
  | 'form'
  | 'ocr'
  | 'compress'
  | 'compare'
  | 'edittext'
  | 'exportAll';

const PATHS: Record<IconName, string[]> = {
  select: ['M5 3l12 6-5 1.5L10 16z'],
  pan: ['M7 11V6a1 1 0 012 0v4', 'M9 10V4a1 1 0 012 0v6', 'M11 10V5a1 1 0 012 0v6', 'M13 11V7a1 1 0 012 0v6c0 3-2 5-5 5s-5-2-5-4l-1-3a1 1 0 012-1l2 3'],
  text: ['M5 5h14', 'M12 5v14', 'M9 19h6'],
  note: ['M5 4h14v12l-4 4H5z', 'M15 20v-4h4'],
  pen: ['M4 20l4-1 10-10-3-3L5 16z', 'M14 6l3 3'],
  rect: ['M4 6h16v12H4z'],
  ellipse: ['M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z'],
  line: ['M5 19L19 5'],
  arrow: ['M5 19L19 5', 'M11 5h8v8'],
  image: ['M4 5h16v14H4z', 'M4 15l5-5 4 4 3-3 4 4', 'M8.5 9.5a1 1 0 100-2 1 1 0 000 2'],
  redact: ['M5 7h14v10H5z'],
  signature: ['M4 17c3-1 5-8 7-8s1 6 3 6 2-4 4-4 2 4 2 4', 'M4 20h16'],
  folder: ['M4 7h6l2 2h8v10H4z'],
  save: ['M5 4h11l3 3v13H5z', 'M8 4v6h8V4', 'M8 20v-6h8v6'],
  saveAs: ['M5 4h11l3 3v6', 'M8 4v6h8V4', 'M5 20H4V4', 'M7 20v-6h5v6', 'M17 20l3-4 2 2-3 4-3 1z'],
  zoomIn: ['M11 4a7 7 0 100 14 7 7 0 000-14', 'M16 16l4 4', 'M8 11h6', 'M11 8v6'],
  zoomOut: ['M11 4a7 7 0 100 14 7 7 0 000-14', 'M16 16l4 4', 'M8 11h6'],
  fitWidth: ['M4 4v16', 'M20 4v16', 'M8 12h8', 'M10 10l-2 2 2 2', 'M14 10l2 2-2 2'],
  fitPage: ['M5 8V4h4', 'M19 8V4h-4', 'M5 16v4h4', 'M19 16v4h-4'],
  rotate: ['M20 12a8 8 0 11-2.3-5.6', 'M20 3v5h-5'],
  search: ['M11 4a7 7 0 100 14 7 7 0 000-14', 'M16 16l4 4'],
  sidebar: ['M4 5h16v14H4z', 'M9 5v14'],
  pages: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  metadata: ['M6 4h9l4 4v12H6z', 'M14 4v5h5', 'M9 13h7', 'M9 16h5'],
  exportImage: ['M4 5h16v14H4z', 'M4 15l4-4 4 4', 'M17 4v8', 'M14 9l3 3 3-3'],
  print: ['M7 9V4h10v5', 'M6 9h12a2 2 0 012 2v6h-4', 'M6 17H4v-6a2 2 0 012-2', 'M7 14h10v6H7z'],
  undo: ['M9 7L4 12l5 5', 'M4 12h11a4 4 0 014 4v1'],
  redo: ['M15 7l5 5-5 5', 'M20 12H9a4 4 0 00-4 4v1'],
  trash: ['M5 7h14', 'M9 7V4h6v3', 'M7 7l1 13h8l1-13', 'M10 11v6', 'M14 11v6'],
  duplicate: ['M8 8h12v12H8z', 'M4 16V4h12'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  form: ['M4 5h16v14H4z', 'M8 9h8', 'M8 12h3', 'M13 12h3', 'M8 15h8'],
  ocr: ['M4 8V4h4', 'M16 4h4v4', 'M20 16v4h-4', 'M8 20H4v-4', 'M8 9h8', 'M8 12h5', 'M8 15h8'],
  compress: ['M4 12h6', 'M7 9l-3 3 3 3', 'M20 12h-6', 'M17 9l3 3-3 3', 'M12 4v16'],
  compare: ['M4 5h7v14H4z', 'M13 5h7v14h-7z', 'M7 9h1', 'M7 12h1', 'M16 9h1', 'M16 12h1'],
  edittext: ['M5 5h9', 'M9 5v9', 'M6 14h6', 'M14 20l4-4 2 2-4 4-3 1z'],
  exportAll: ['M4 5h10v10H4z', 'M8 19h12V9h-4', 'M4 15l3-3 3 3']
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }): ReactElement {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
