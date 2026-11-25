/**
 * BytePlus ModelArk API Client
 *
 * Direct API client for BytePlus AI services:
 * - Seed LLM: Text generation for scripts
 * - Seedream: Image generation for keyframes
 * - Seedance: Video generation from images
 */

function getConfig() {
  const API_BASE = process.env.BYTEPLUS_API_BASE || 'https://ark.ap-southeast.bytepluses.com/api/v3';
  const API_KEY = process.env.ARK_API_KEY;
  const SEED_LLM_MODEL = process.env.BYTEPLUS_SEED_LLM_MODEL || 'dola-seed-2-1-turbo-260628';
  const SEEDREAM_MODEL = process.env.BYTEPLUS_SEEDREAM_MODEL || 'seedream-5-0-260128';
  const SEEDANCE_MODEL = process.env.BYTEPLUS_SEEDANCE_MODEL || 'seedance-1-0-pro-fast-251015';

  return { API_BASE, API_KEY, SEED_LLM_MODEL, SEEDREAM_MODEL, SEEDANCE_MODEL };
}

function apiError(status: number): Error {
  return new Error(`BytePlus API request failed with status ${status}`);
}

/** Generate text using Seed LLM or DeepSeek. */
export async function generateText(
  prompt: string,
  systemPrompt?: string,
): Promise<string> {
  const { API_BASE, API_KEY, SEED_LLM_MODEL } = getConfig();

  if (!API_KEY) {
    throw new Error('BytePlus credentials are not configured');
  }

  const response = await fetch(`${API_BASE}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: SEED_LLM_MODEL,
      stream: false,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt,
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    throw apiError(response.status);
  }

  const data = await response.json();
  const messageOutput = data.output?.find((item: { type?: string }) => item.type === 'message');
  const text = messageOutput?.content?.[0]?.text;
  if (typeof text === 'string' && text.trim()) {
    return text;
  }

  throw new Error('BytePlus returned an unexpected text response');
}

/** Generate an image using Seedream. */
export async function generateImageFromPrompt(
  prompt: string,
  options?: {
    size?: '2k' | '3k' | '4k';
    watermark?: boolean;
  },
): Promise<string> {
  const { API_BASE, API_KEY, SEEDREAM_MODEL } = getConfig();

  if (!API_KEY) {
    throw new Error('BytePlus credentials are not configured');
  }

  const response = await fetch(`${API_BASE}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: SEEDREAM_MODEL,
      prompt,
      response_format: 'url',
      size: options?.size || '2k',
      stream: false,
      watermark: options?.watermark ?? false,
    }),
  });

  if (!response.ok) {
    throw apiError(response.status);
  }

  const data = await response.json();
  const imageUrl = data.data?.[0]?.url;
  if (typeof imageUrl === 'string' && imageUrl.length >= 10) {
    return imageUrl;
  }

  throw new Error('BytePlus returned no image URL');
}

/** Generate a video from an image using Seedance. */
export async function generateVideoFromImage(
  imageUrl: string,
  options?: {
    prompt?: string;
    duration?: number;
    resolution?: string;
  },
): Promise<string> {
  const { API_BASE, API_KEY, SEEDANCE_MODEL } = getConfig();

  if (!API_KEY) {
    throw new Error('BytePlus credentials are not configured');
  }

  const createResponse = await fetch(`${API_BASE}/contents/generations/tasks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: SEEDANCE_MODEL,
      content: [
        {
          type: 'text',
          text: options?.prompt || 'Create a beautiful video',
        },
        {
          type: 'image_url',
          image_url: { url: imageUrl },
        },
      ],
    }),
  });

  if (!createResponse.ok) {
    throw apiError(createResponse.status);
  }

  const taskData = await createResponse.json();
  const taskId = taskData.id;
  if (typeof taskId !== 'string' || !taskId) {
    throw new Error('BytePlus returned no video task ID');
  }

  return pollVideoTask(taskId);
}

async function pollVideoTask(taskId: string): Promise<string> {
  const { API_BASE, API_KEY } = getConfig();
  const maxAttempts = 120;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const response = await fetch(`${API_BASE}/contents/generations/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });

    if (!response.ok) {
      throw apiError(response.status);
    }

    const data = await response.json();
    if (data.status === 'completed' && typeof data.output?.url === 'string') {
      return data.output.url;
    }
    if (data.status === 'failed') {
      throw new Error('BytePlus video task failed');
    }

    await new Promise((resolve) => setTimeout(resolve, 5000));
    attempts++;
  }

  throw new Error('BytePlus video task timed out');
}

/** Test API connectivity for server-side diagnostics only. */
export async function testConnection(): Promise<{ text: boolean; image: boolean; video: boolean }> {
  const results = { text: false, image: false, video: false };

  try {
    await generateText('Say "hello" in one word.');
    results.text = true;
  } catch {
    // Keep diagnostics server-side and do not expose provider details.
  }

  try {
    await generateImageFromPrompt('A simple red circle on white background', { size: '2k' });
    results.image = true;
  } catch {
    // Keep diagnostics server-side and do not expose provider details.
  }

  return results;
}
