import type { AutomaticSpeechRecognitionPipeline, Tensor } from '@huggingface/transformers';
import { chineseText, promptEcho, promptFor } from './whisper-text';

export async function recognizeWindow(asr:AutomaticSpeechRecognitionPipeline, samples:Float32Array,
    language:string|undefined, terms:string[], previous:string) {
  const {processor,model,tokenizer}=asr;
  const {input_features:inputs}=await processor(samples);
  const [prev,start,zh,en,task,noTime] = tokenizer.model.convert_tokens_to_ids([
    '<|startofprev|>','<|startoftranscript|>','<|zh|>','<|en|>','<|transcribe|>','<|notimestamps|>'
  ]);
  // In 3.8.1 omitting language defaults to English. Ask Whisper for the language
  // token first in auto mode so a Chinese hint cannot force English audio to Chinese.
  let lang = language==='zh' ? zh : en;
  if (!language) {
    const opts={inputs,decoder_input_ids:[start],max_new_tokens:1};
    const detected = await model.generate(opts) as Tensor;
    const id = Number(detected.data[1]);
    if (id>start && id<task) lang=id;
    detected.dispose();
  }
  const encode = (s:string)=>tokenizer.encode(s,{add_special_tokens:false});
  const hint = promptFor(encode,terms,previous.replace(/<\|.*?\|>/g,''),lang===zh);
  // Whisper 3.8.1 ignores prompt_ids. Use the pipeline's processor and model directly:
  // the stock ASR decoder otherwise decodes the previous-text prefix as part of the audio.
  const decoder_input_ids = [...(hint.ids.length ? [prev,...hint.ids] : []),start,lang,task,noTime];
  const tokens = await model.generate({inputs,decoder_input_ids}) as Tensor;
  try {
    const ids = Array.from(tokens.data as BigInt64Array,Number).slice(decoder_input_ids.length);
    if (!ids.length) return '';
    const raw = tokenizer.decode(ids,{skip_special_tokens:true,clean_up_tokenization_spaces:false}).trim();
    const text = lang===zh || (!language && lang===en && /\p{Script=Han}/u.test(raw)) ? chineseText(raw) : raw;
    return promptEcho(text,hint) ? '' : text;
  } finally { tokens.dispose(); }
}
