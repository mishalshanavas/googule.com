interface LocalModel {
  availability: () => Promise<string>;
  create: (options: { initialPrompts: { role: 'system'; content: string }[]; signal: AbortSignal }) => Promise<{
    prompt: (input: string, options: { signal: AbortSignal }) => Promise<string>;
    destroy: () => void;
  }>;
}

export async function promptOnDevice(instructions: string, input: string, signal: AbortSignal) {
  const model = (globalThis as typeof globalThis & { LanguageModel?: LocalModel }).LanguageModel;
  if (!model || await model.availability() !== 'available' || signal.aborted) return;
  const session = await model.create({ signal, initialPrompts: [{ role: 'system', content: instructions }] });
  try {
    const text = (await session.prompt(input, { signal })).trim();
    if (!signal.aborted) return text;
  } finally {
    session.destroy();
  }
}
