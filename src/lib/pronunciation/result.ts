// Map the Pronunciada WASM JSON payload to the public PronunciationResult contract.
import type {
  PronunciationPhone,
  PronunciationResult,
  PronunciationScores,
  PronunciationWord
} from '../types';

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function mapPhone(raw: unknown): PronunciationPhone | null {
  const obj = record(raw);
  if (!obj) return null;
  const ipa = typeof obj.ipa === 'string' ? obj.ipa : '';
  if (!ipa) return null;
  const prob = finite(obj.prob) ?? 0;
  const start = finite(obj.start);
  const end = finite(obj.end);
  return {
    ipa,
    prob,
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {}),
    ...(typeof obj.omitted === 'boolean' ? { omitted: obj.omitted } : {})
  };
}

function mapWord(raw: unknown): PronunciationWord | null {
  const obj = record(raw);
  if (!obj) return null;
  const text = typeof obj.text === 'string' ? obj.text : '';
  const prob = finite(obj.prob) ?? 0;
  const start = finite(obj.start);
  const end = finite(obj.end);
  const phones = Array.isArray(obj.phones)
    ? obj.phones.map(mapPhone).filter((phone): phone is PronunciationPhone => phone !== null)
    : [];
  return {
    text,
    prob,
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {}),
    ...(typeof obj.omitted === 'boolean' ? { omitted: obj.omitted } : {}),
    phones
  };
}

export function mapPronunciationResult(raw: unknown): PronunciationResult {
  const obj = record(raw) ?? {};
  const prob = finite(obj.prob) ?? 0;
  const completeness = finite(obj.completeness);
  const strictness = finite(obj.strictness);
  const rawScores = record(obj.scores);
  let scores: PronunciationScores | undefined;
  if (rawScores) {
    const accuracy = finite(rawScores.accuracy);
    const fluency = finite(rawScores.fluency);
    const prosodic = finite(rawScores.prosodic);
    const total = finite(rawScores.total);
    if (accuracy !== undefined || fluency !== undefined || prosodic !== undefined || total !== undefined) {
      scores = {
        ...(accuracy !== undefined ? { accuracy } : {}),
        ...(fluency !== undefined ? { fluency } : {}),
        ...(prosodic !== undefined ? { prosodic } : {}),
        ...(total !== undefined ? { total } : {})
      };
    }
  }
  const warnings = Array.isArray(obj.warnings)
    ? obj.warnings.filter((item): item is string => typeof item === 'string')
    : [];
  const words = Array.isArray(obj.words)
    ? obj.words.map(mapWord).filter((word): word is PronunciationWord => word !== null)
    : [];
  return {
    prob,
    ...(completeness !== undefined ? { completeness } : {}),
    ...(strictness !== undefined ? { strictness } : {}),
    ...(scores ? { scores } : {}),
    warnings,
    words
  };
}
