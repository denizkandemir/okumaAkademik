/**
 * Sahte mod (AI_MODE=mock): ağsız, sabit ve şemaya uyan çıktılar. Testler ve anahtarsız yerel
 * geliştirme bunlarla çalışır. Aynı girdi her zaman aynı çıktıyı verir.
 */
import type { AiTaskInput, AiTaskName, AiTaskOutput } from './tasks.js';

type MockBuilders = { [N in AiTaskName]: (input: AiTaskInput<N>) => AiTaskOutput<N> };

const sampleQuestion = {
  prompt: 'Hikâyede serçe nereye uçtu?',
  options: ['Ağaca', 'Çatıya', 'Göle'],
  correctIndex: 0,
};

const MOCKS: MockBuilders = {
  'ai.ping': () => ({ pong: true }),
  'content.generate': (input) => ({
    title: `Örnek metin: ${input.topic}`,
    body: 'Minik serçe sabah erkenden uyandı. Güneşi görünce ağaca uçtu ve şarkı söyledi.',
    questions: Array.from({ length: input.questionCount }, () => sampleQuestion),
  }),
  'content.review': () => ({
    scores: { ageFit: 4, accuracy: 4, singleAnswer: 4, turkish: 4, examFit: 4 },
    verdict: 'approve',
    notes: [],
  }),
  'plan.weekly': () => ({
    focus: 'Bu hafta anlamayı güçlendirmeye odaklanılır.',
    items: [{ exercise: 'tekrarli_okuma', count: 3 }],
  }),
  'report.weekly': () => ({
    summary: 'Çocuğunuz bu hafta düzenli okudu ve soruların çoğunu doğru cevapladı.',
    highlights: ['Düzenli okuma'],
    nextStep: 'Her gün kısa bir hikâye okumaya devam edin.',
  }),
  'report.monthly': () => ({
    summary: 'Çocuğunuz bu ay okuma alışkanlığını sürdürdü.',
    highlights: ['Düzenli okuma'],
    nextStep: 'Gelecek ay yeni bir şehre geçmeyi hedefleyin.',
  }),
  'piril.message': () => ({ message: 'Harika bir iş çıkardın, yolculuğumuz sürüyor!' }),
  'feedback.summary': () => ({
    feedback: 'Hikâyenin başını çok güzel anlatmışsın. Sonunda ne olduğunu da ekler misin?',
  }),
  'qa.text': () => ({ answer: 'Güzel bir soru! Cevabı metnin ikinci paragrafında arayalım.' }),
  'explain.wrong_answer': (input) => ({
    explanations: input.options
      .map((_, index) => index)
      .filter((index) => index !== input.correctIndex)
      .map((optionIndex) => ({
        optionIndex,
        text: 'Bu seçenek metinde geçmiyor. Metni bir daha okuyup ipucunu bulalım.',
      })),
  }),
};

export function mockOutput<N extends AiTaskName>(task: N, input: AiTaskInput<N>): AiTaskOutput<N> {
  return (MOCKS[task] as (input: AiTaskInput<N>) => AiTaskOutput<N>)(input);
}
