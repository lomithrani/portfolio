import { defineMessages } from '../i18n';

// What the "Send your proposal" form of the page for recruiters says of a proposal it refuses
// (parseRoleProposal), under the field it is about
export const roleProposalMessages = defineMessages({
	nameRequired: { en: 'Give your name.', fr: 'Indiquez votre nom.' },
	/** The name or the message: shown under the field, which it does not need to name */
	textTooLong: {
		en: (max: number) => `This is at most ${max} characters.`,
		fr: (max: number) => `Utilisez ${max} caractères au maximum.`
	},
	/** The journey asks for no job before: the message is all the proposal says */
	messageRequired: {
		en: 'Say what you are proposing: the role, the company, the pay range.',
		fr: "Décrivez ce que vous proposez : le poste, l'entreprise, la fourchette de rémunération."
	}
});
