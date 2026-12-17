/** Largest single file the app imports, attaches as an original, or converts. */
// Keep in sync with MAX_DROPPED_FILE_BYTES in src-tauri/src/lib.rs.
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
export const MAX_IMPORT_LABEL = '200 MB';
