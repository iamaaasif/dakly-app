import { describe, expect, it } from 'vitest';

import { extractPageText } from './page-text';

describe('extractPageText', () => {
  it('keeps visible Bangla and English text and drops scripts, styles and comments', () => {
    const page = extractPageText(`<!doctype html><html><head><title> রুমি &amp; কো | Home </title>
      <style>.a{color:red}</style><script>var price = 1;</script></head>
      <body><h1>ডেলিভারি</h1><p>ঢাকার ভিতরে ৬০ টাকা,<br>বাইরে ১২০ টাকা।</p>
      <!-- hidden note --><noscript>enable js</noscript><div>Exchange   in 3 days</div></body></html>`);

    expect(page.title).toBe('রুমি & কো | Home');
    expect(page.text).toBe('ডেলিভারি\nঢাকার ভিতরে ৬০ টাকা,\nবাইরে ১২০ টাকা।\nExchange in 3 days');
  });

  it('decodes numeric and named entities and ignores invalid code points', () => {
    expect(
      extractPageText('<p>&#2476;&#x9BE;&#2434;&#2482;&#2494; &taka;100 &#0; &#xD800; &nope;</p>')
        .text,
    ).toBe('বাংলা ৳100 &nope;');
  });

  it('returns no title for a page without one', () => {
    expect(extractPageText('<p>Cash on delivery</p>')).toEqual({
      title: null,
      text: 'Cash on delivery',
    });
  });
});
