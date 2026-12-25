import { defineMessages } from 'portfolio-common';

export const m = defineMessages({
	/** Backed by: services/inAppBrowser.ts (Google signs nobody in from another app's browser) */
	openElsewhere: {
		en: 'Google may refuse to sign you in from inside another app. If it does, copy this link and open it in your browser (Safari, Chrome…).',
		fr: "Google peut refuser la connexion depuis une autre application. Si c'est le cas, copiez ce lien et ouvrez-le dans votre navigateur (Safari, Chrome…)."
	},
	/** Google's script did not load: the local button stays, to try again */
	unavailable: {
		en: 'Google sign-in could not be loaded. Check your connection, then try again.',
		fr: "La connexion avec Google n'a pas pu se charger. Vérifiez votre connexion internet, puis réessayez."
	}
});
