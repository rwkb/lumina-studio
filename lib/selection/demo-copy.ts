import type { DurationLabel, Locale } from './contract';

export interface DemoCopy {
  hook: string;
  body: string;
  cta: string;
  voiceover: string;
  caption: string;
  hashtags: string;
}

const ENGLISH: DemoCopy = {
  hook: 'Meet the small ritual that makes every day feel more considered.',
  body: 'See the texture in a calm close-up, then follow the product through a simple everyday routine. The story stays focused on the product and its visual details.',
  cta: 'Save this idea for your next routine.',
  voiceover: 'Meet the small ritual that makes every day feel more considered. See the texture in a calm close-up, then follow the product through a simple everyday routine. Save this idea for your next routine.',
  caption: 'A considered product story, prepared as a generic preview.',
  hashtags: '#productstory #beauty #routine',
};
const HANT: DemoCopy = {
  hook: '看看讓日常更從容的小小儀式。',
  body: '先用柔和近景呈現質地，再帶入簡單的日常使用情境。畫面聚焦產品細節，保持包裝與色彩的一致。',
  cta: '收藏這個日常靈感。',
  voiceover: '看看讓日常更從容的小小儀式。先用柔和近景呈現質地，再帶入簡單的日常使用情境。收藏這個日常靈感。',
  caption: '以細節呈現產品故事，這是通用預覽。',
  hashtags: '#產品故事 #日常 #美妝',
};
const HANS: DemoCopy = {
  hook: '看看让日常更从容的小小仪式。',
  body: '先用柔和近景呈现质地，再带入简单的日常使用情境。画面聚焦产品细节，保持包装与色彩的一致。',
  cta: '收藏这个日常灵感。',
  voiceover: '看看让日常更从容的小小仪式。先用柔和近景呈现质地，再带入简单的日常使用情境。收藏这个日常灵感。',
  caption: '以细节呈现产品故事，这是通用预览。',
  hashtags: '#产品故事 #日常 #美妆',
};

export function getDemoCopy(locale: Locale, _style?: string, _duration?: DurationLabel): DemoCopy {
  return { ...(locale === 'en' ? ENGLISH : locale === 'zh-Hant' ? HANT : HANS) };
}
export const DEMO_COPY: Readonly<Record<Locale, DemoCopy>> = Object.freeze({ en: ENGLISH, 'zh-Hant': HANT, 'zh-Hans': HANS });
