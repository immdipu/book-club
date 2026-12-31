import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isBuilt, Room } from './helpers.ts';

/** Replaces the voice of the browser, and only writes down what it should say. */
const fakeVoice = () => {
  const spoken: string[] = ((window as any).spoken = []);
  let current: SpeechSynthesisUtterance | null = null;
  speechSynthesis.speak = (speech) => {
    current = speech;
    if (speech.text.trim()) spoken.push(speech.text);
    speech.onstart?.({} as SpeechSynthesisEvent);
    setTimeout(() => speech.onend?.({} as SpeechSynthesisEvent), 700);
  };
  speechSynthesis.cancel = () => current?.onerror?.({} as SpeechSynthesisErrorEvent);
};

describe('the voice and the word quiz', { concurrency: 5 }, () => {
  it('reads highlighted words aloud until they are let go', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('ana', 3);
    const ana = room.of('ana');
    await ana.evaluate(() => {
      (window as any).isTalking = false;
      speechSynthesis.speak = (speech) => {
        (window as any).isTalking = true;
        speech.onstart?.(new Event('start') as SpeechSynthesisEvent);
      };
      speechSynthesis.cancel = () => ((window as any).isTalking = false);
    });
    const isTalking = () => ana.evaluate(() => (window as any).isTalking);
    await room.drag('ana', [0.3, 0.3], [0.6, 0.35]);
    await ana.getByRole('button', { name: 'Hear it' }).click();
    // A quicker second click counts as a double tap.
    await room.page.waitForTimeout(600);
    await ana.getByRole('button', { name: 'Stop' }).click();
    assert.equal(await isTalking(), false);
    await room.page.waitForTimeout(600);
    await ana.getByRole('button', { name: 'Hear it' }).click();
    await ana.getByRole('button', { name: 'Stop' }).waitFor();
    assert.equal(await isTalking(), true);
    await room.press('ana', 'ArrowRight');
    await ana.locator('.held-bar').waitFor({ state: 'detached' });
    assert.equal(await isTalking(), false);
    await room.finish();
  });

  it('reads aloud to everyone, sentence by sentence', async () => {
    const room = await Room.open('ana,minh,yusuf', '', undefined, fakeVoice);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.waitForPage('yusuf', 2);
    const spoken = (id: string) => room.of(id).evaluate(() => (window as any).spoken as string[]);
    const waitForWords = (id: string, words: string) =>
      room
        .of(id)
        .waitForFunction(
          (words) => (window as any).spoken.some((text: string) => text.includes(words)),
          words,
        );

    // Without control nobody can start the voice, not even with a forged message.
    assert.equal(await room.of('minh').getByRole('button', { name: 'Listen together' }).count(), 0);
    const table = await room.watchTable();
    await room.press('ana', 'ArrowLeft');
    await room.press('ana', 'ArrowRight');
    await room.join('leo');
    await room.page.waitForFunction(() => (window as any).table);
    const voice = { page: 1, from: 0, to: 2, speed: 1 };
    await room.sendAs('minh', 'ana', { type: 'voice', book: (await table()).book.id, voice });
    await room.page.waitForTimeout(400);
    assert.equal(await room.of('ana').locator('.spoken').count(), 0);

    await room.of('ana').getByRole('button', { name: 'Listen together' }).click();
    // The human voice is a large download, so the app asks first.
    await room.of('ana').getByRole('button', { name: 'Use the simple voice' }).click();
    await room.of('minh').getByRole('button', { name: 'Tap to hear the book' }).click();
    await waitForWords('ana', 'High above the city');
    // On a busy computer, the first sentences are over before minh taps.
    await room.of('minh').waitForFunction(() => (window as any).spoken.length > 0);
    const [heardByMinh] = await spoken('minh');
    assert.ok((await spoken('ana')).includes(heardByMinh));
    await room.of('minh').locator('.panel:not([inert]) .spoken').first().waitFor();
    // The voice is silent before a person taps, and after they turn it off.
    assert.deepEqual(await spoken('yusuf'), []);
    await room.of('minh').getByRole('button', { name: 'Turn the voice off' }).click();
    await room.of('minh').getByRole('button', { name: 'Turn the voice on' }).waitFor();
    const before = (await spoken('minh')).length;
    await room.page.waitForTimeout(1600);
    assert.equal((await spoken('minh')).length, before);

    await room.of('ana').getByRole('button', { name: 'Stop listening' }).click();
    await room.of('minh').locator('.spoken').first().waitFor({ state: 'detached' });
    await room.finish();
  });

  it('pauses for everyone, and goes on with the same sentence', async () => {
    const room = await Room.open('ana,minh', '', undefined, fakeVoice);
    const [ana, minh] = [room.of('ana'), room.of('minh')];
    const spoken = (frame: typeof ana) => frame.evaluate(() => (window as any).spoken as string[]);
    const marked = '.panel:not([inert]) .spoken';
    const pause = async (frame: typeof ana) => {
      await frame.getByRole('button', { name: 'Pause listening' }).click();
      for (const other of [ana, minh]) {
        await other.getByRole('button', { name: 'Continue listening' }).waitFor();
      }
    };
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.giveControl('ana', 0);
    await ana.getByRole('button', { name: 'Listen together' }).click();
    await ana.getByRole('button', { name: 'Use the simple voice' }).click();
    await minh.getByRole('button', { name: 'Tap to hear the book' }).click();
    await minh.waitForFunction(() => (window as any).spoken.length > 0);

    await pause(ana);
    const before = { ana: await spoken(ana), minh: await spoken(minh) };
    await room.page.waitForTimeout(1600);
    assert.deepEqual({ ana: await spoken(ana), minh: await spoken(minh) }, before);
    await minh.locator(marked).first().waitFor();
    await ana.getByRole('button', { name: 'Continue listening' }).click();
    await ana.waitForFunction((count) => (window as any).spoken.length > count, before.ana.length);
    assert.equal((await spoken(ana))[before.ana.length], before.ana.at(-1));
    await minh.waitForFunction(
      (count) => (window as any).spoken.length > count,
      before.minh.length,
    );

    // Someone else with control can pause it too, and then a page turn does not start it again.
    await pause(minh);
    const count = (await spoken(ana)).length;
    const minhCount = (await spoken(minh)).length;
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 3);
    await room.page.waitForTimeout(1200);
    assert.equal((await spoken(ana)).length, count);
    await ana.getByRole('button', { name: 'Continue listening' }).click();
    await ana.locator(marked).first().waitFor();
    // Minh paused it, and still hears the first sentence when someone else goes on.
    await minh.waitForFunction((count) => (window as any).spoken.length > count, minhCount);
    assert.equal((await spoken(minh))[minhCount], (await spoken(ana))[count]);
    await minh.getByRole('button', { name: 'Stop listening' }).click();
    for (const frame of [ana, minh]) {
      await frame.getByRole('button', { name: 'Listen together' }).waitFor();
    }
    await room.finish();
  });

  it('tells people who join that the room is listening, and offers them the voice', async () => {
    const room = await Room.open('ana,minh');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const voice = { page: 0, from: 0, to: 2, speed: 1, speaker: 'woman' };
    await room.sendAs('ana', 'minh', { type: 'voice', book: (await table()).book.id, voice });
    const minh = room.of('minh');
    await minh.getByText('The room is listening to the book').waitFor();
    assert.equal(await minh.getByRole('button', { name: 'Tap to hear the book' }).count(), 0);
    await minh.getByRole('button', { name: 'Not now' }).click();
    await minh.getByText('The room is listening').waitFor({ state: 'detached' });
    // The speaker button brings it back.
    await minh.getByRole('button', { name: 'Turn the voice on' }).click();
    await minh.getByRole('button', { name: 'Get the voice, 70 MB' }).waitFor();
    await room.finish();
  });

  it('is silent while minimized', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    const ana = room.of('ana');
    await ana.evaluate(() => {
      (window as any).calls = [];
      speechSynthesis.cancel = () => (window as any).calls.push('cancel');
    });
    await room.toggleMinimized('ana');
    await ana.locator('.app.minimized').waitFor();
    assert.deepEqual(await ana.evaluate(() => (window as any).calls), ['cancel']);
    assert.equal(await ana.locator('.top-bar').count(), 0);
    await room.finish();
  });

  // It reads the state from the source files, which the built app does not have.
  it(
    'plays a word quiz with everyone, also with someone who joins in the middle',
    { skip: isBuilt },
    async () => {
      const room = await Room.open('ana,minh,yusuf');
      // A private PDF, so the others only have the pages that were sent to them.
      await room.openFile('ana', '../../public/books/magi.pdf');
      for (const id of ['minh', 'yusuf']) await room.of(id).locator('.rail').waitFor();
      await room.press('ana', 'ArrowRight', 3);
      for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 4);
      const kind = await room.of('minh').evaluate(async () => {
        const store = '/src/state.ts';
        return (await import(store)).get().book.pages.kind;
      });
      assert.equal(kind, 'sent');
      const quiz = (id: string) => room.of(id).getByRole('dialog', { name: 'Word quiz' });
      const choice = (id: string, place: number) =>
        quiz(id).locator('.quiz-choices button').nth(place);
      const words = (id: string) =>
        quiz(id).locator('.quiz-choices button > span:first-of-type').allTextContents();
      const state = (id: string) =>
        room.of(id).evaluate(async () => {
          const store = '/src/state.ts';
          const { quiz, table } = (await import(store)).get();
          return { quiz, book: table?.book?.id };
        });

      // Without control nobody can start a quiz, not even with a forged message.
      await room.of('minh').getByRole('button', { name: 'Contents' }).click();
      await room.settle('minh');
      await room.of('minh').getByRole('button', { name: 'Words' }).click();
      assert.equal(
        await room
          .of('minh')
          .getByRole('button', { name: /word quiz/ })
          .count(),
        0,
      );
      await room.press('minh', 'Escape');
      const question = { page: 3, from: 0, to: 9, gap: 4, choices: [4, 20, 30, 40] };
      const forged = {
        id: 'x',
        number: 0,
        count: 5,
        question,
        isShown: false,
        isOver: false,
        answers: {},
        right: {},
      };
      await room.sendAs('minh', 'ana|yusuf', {
        type: 'quiz',
        book: (await state('ana')).book,
        quiz: forged,
      });
      await room.page.waitForTimeout(400);
      assert.equal((await quiz('ana').count()) + (await quiz('yusuf').count()), 0);

      await room.of('ana').getByRole('button', { name: 'Contents' }).click();
      await room.settle('ana');
      await room.of('ana').getByRole('button', { name: 'Words' }).click();
      await room.settle('ana');
      await room.of('ana').getByRole('button', { name: 'Play a word quiz together' }).click();
      for (const id of ['ana', 'minh', 'yusuf'])
        await choice(id, 0)
          .filter({ hasText: /\p{L}{4}/u })
          .waitFor();
      assert.deepEqual(await words('minh'), await words('ana'));
      assert.deepEqual(await words('yusuf'), await words('ana'));

      const first = (await state('ana')).quiz.question;
      const right = first.choices.indexOf(first.gap);
      await choice('ana', right).click();
      await choice('minh', (right + 1) % 4).click();
      await quiz('ana').getByText('2 of 3 answered').waitFor();
      assert.equal(await quiz('minh').locator('.right').count(), 0);
      await choice('yusuf', right).click();
      await quiz('ana').getByText('Right!').waitFor();
      await quiz('minh').getByText('Not this time').waitFor();
      assert.equal(await choice('minh', right).locator('.avatar').count(), 2);

      // Leo's frame is in a second row, and Chrome slows down frames that are out of view.
      await room.page.setViewportSize({ width: 1780, height: 1560 });
      await room.join('leo');
      await room.settle('ana');
      await quiz('ana').getByRole('button', { name: 'Next word' }).click();
      // Yusuf closes the quiz, so nobody waits for him. Leo has just joined and plays along.
      await quiz('yusuf').getByRole('button', { name: 'Close the quiz' }).click();
      await quiz('leo').getByText('2 of').waitFor();
      const second = (await state('leo')).quiz.question;
      const next = second.choices.indexOf(second.gap);
      for (const id of ['ana', 'minh', 'leo']) await choice(id, next).click();
      await quiz('leo').getByText('Right!').waitFor();
      assert.equal(await quiz('yusuf').count(), 0);
      assert.deepEqual((await state('minh')).quiz.right, { ana: 2, minh: 1, yusuf: 1, leo: 1 });

      // The quiz ends for everyone when the person who started it ends it.
      await quiz('ana').getByRole('button', { name: 'End the quiz' }).click();
      for (const id of ['ana', 'minh', 'leo']) await quiz(id).waitFor({ state: 'detached' });
      await room.finish();
    },
  );

  it('plays a word quiz alone, to the result', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    const ana = room.of('ana');
    await ana.getByRole('button', { name: 'Contents' }).click();
    await room.settle('ana');
    await ana.getByRole('button', { name: 'Words' }).click();
    await room.settle('ana');
    await ana.getByRole('button', { name: 'Play a word quiz' }).click();
    for (let number = 1; number <= 5; number += 1) {
      await ana.getByText(`${number} of 5`).waitFor();
      await room.settle('ana');
      await ana.locator('.quiz-choices button').first().click();
      await ana.locator('.quiz-choices .right').waitFor();
      await room.settle('ana');
      await ana
        .getByRole('button', { name: number === 5 ? 'See the result' : 'Next word' })
        .click();
    }
    await ana.getByText(/\d of 5 right/).waitFor();
    await room.press('ana', 'Escape');
    await ana.locator('.quiz').waitFor({ state: 'detached' });
    await room.waitForPage('ana', 1);
    await room.finish();
  });

  it('downloads the human voice only once, even when it cannot start', async () => {
    const room = await Room.open('ana');
    let downloads = 0;
    await room.page.route('https://huggingface.co/**', (route) => {
      const url = route.request().url();
      if (url.endsWith('.gguf')) downloads += 1;
      const siblings = ['config.json', 'tokenizer.json', 'model.q8.gguf'];
      const answer = { sha: 'test', siblings: siblings.map((rfilename) => ({ rfilename })) };
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(url.includes('/api/') ? answer : 'This is not a voice.'),
      });
    });
    const listen = async () => {
      await room.openFreeBook('ana', 'The Happy Prince');
      await room.of('ana').getByRole('button', { name: 'Listen together' }).click();
    };
    await listen();
    await room.of('ana').getByRole('button', { name: 'Get the human voice' }).click();
    await room.of('ana').getByText('The human voice could not start').waitFor();
    await room.leave('ana');
    await room.join('ana', 'OWNER');

    // Someone who picks the human voice again gets it from this device.
    await listen();
    await room.of('ana').getByRole('button', { name: 'Stop listening' }).waitFor();
    assert.equal(await room.of('ana').getByText('Get the human voice').count(), 0);
    assert.equal(downloads, 1);
    await room.finish();
  });
});
