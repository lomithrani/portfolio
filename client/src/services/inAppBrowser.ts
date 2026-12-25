// The browser inside another app (a link opened from LinkedIn, Facebook, Instagram...): Google
// refuses to sign people in there ("Android and iOS webviews are not supported for user sign-in",
// https://developers.google.com/identity/gsi/web/guides/supported-browsers), so a page that asks for
// a sign-in says to open it in the phone's own browser (SignInButton.svelte). Told from the
// User-Agent, which an app may change: only ever a hint, never a reason to hide a control.

/** Apps that name themselves */
const APP_BROWSERS = /LinkedInApp|FBAN|FBAV|FB_IAB|Instagram|Snapchat|MicroMessenger|\bLine\//i;
/** Android says `wv` in a WebView */
const ANDROID_WEBVIEW = /Android.*;\s*wv\)/i;
/** On iOS, every browser says Safari/ but a WebView of an app */
const IOS = /\((?:iPhone|iPad|iPod)[^)]*\).*AppleWebKit/i;

/** Whether `userAgent` is the browser of another app, where Google does not sign people in */
export const isInAppBrowser = (userAgent: string): boolean =>
	APP_BROWSERS.test(userAgent) ||
	ANDROID_WEBVIEW.test(userAgent) ||
	(IOS.test(userAgent) && !/Safari\//i.test(userAgent));
