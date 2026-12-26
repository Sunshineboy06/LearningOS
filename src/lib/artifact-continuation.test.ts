import { expect, it } from 'vitest';
import { ARTIFACT_CONTINUATION_MARKER, isArtifactContinuationPrompt, isArtifactRequest } from './companion';
import { ARTIFACT_CONTINUE_PROMPT, artifactContinuePrompt } from './artifact-review';

// The host used to recognize its own injected continuation prompt with a fuzzy regex. It is now a
// single-sourced protocol marker, so the prompt and the recognizer cannot drift apart.
it('builds the continuation prompt from the shared marker', () => {
  expect(ARTIFACT_CONTINUE_PROMPT.startsWith(ARTIFACT_CONTINUATION_MARKER)).toBe(true);
  expect(isArtifactContinuationPrompt(ARTIFACT_CONTINUE_PROMPT)).toBe(true);
  expect(isArtifactContinuationPrompt(artifactContinuePrompt({ missingHints: ['缺 2 题'] }))).toBe(true);
  expect(isArtifactRequest(artifactContinuePrompt({ missingHints: [] }))).toBe(true);
});

it('does not treat a user sentence that merely mentions the checklist as the host prompt', () => {
  expect(isArtifactContinuationPrompt('帮我对照覆盖清单看看还缺什么')).toBe(false);
  expect(isArtifactRequest('帮我删除今天生成的数学分析文档')).toBe(false);
});