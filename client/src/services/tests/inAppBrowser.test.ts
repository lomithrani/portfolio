import { describe, it, expect } from 'vitest';
import { isInAppBrowser } from '../inAppBrowser';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9';

describe('isInAppBrowser', () => {
	it('knows the browser of another app', () => {
		for (const userAgent of [
			`${IPHONE} (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.31.1`,
			`${IPHONE} (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]`,
			`${IPHONE} (KHTML, like Gecko) Mobile/15E148`,
			`${ANDROID} Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36`,
			`${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 LinkedInApp`
		]) {
			expect(isInAppBrowser(userAgent), userAgent).toBe(true);
		}
	});

	it('leaves the browsers people open themselves alone', () => {
		for (const userAgent of [
			`${IPHONE} (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1`,
			`${IPHONE} (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1`,
			`${IPHONE} (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15`,
			`${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36`,
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
			''
		]) {
			expect(isInAppBrowser(userAgent), userAgent).toBe(false);
		}
	});
});
