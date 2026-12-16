export interface FileNameParts {
  base: string;
  ext: string;
}

/**
 * Split a file name into the body and its final extension so long names can be truncated in the
 * middle while keeping `.pdf` / `.docx` / `.md` visible.
 */
export function splitFileName(name: string): FileNameParts {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot > 0 && dot < trimmed.length - 1) {
    return { base: trimmed.slice(0, dot), ext: trimmed.slice(dot) };
  }
  return { base: trimmed, ext: '' };
}
