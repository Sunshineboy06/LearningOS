export type ImportErrorCode = 'empty' | 'unsupported' | 'parse' | 'too-large';

export class ImportError extends Error {
  constructor(
    public code: ImportErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'ImportError';
  }
}
