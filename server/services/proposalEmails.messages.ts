import { defineMessages } from 'portfolio-common';

/**
 * The email that tells a portfolio's owner a recruiter sent them a proposal (services/proposalEmails.ts),
 * in the owner's language. Plain text. It names the job and its score, never who sent it nor what
 * they wrote: the owner reads that on the site
 */
export const m = defineMessages({
  /** Without a job to name (the journey asked for none, or its title is not one to repeat) */
  subject: {
    en: 'You received a proposal',
    fr: 'Vous avez reçu une proposition'
  },
  /** `job`: its title, with its company when the posting names one */
  subjectJob: {
    en: (job: string) => `New proposal: ${job}`,
    fr: (job: string) => `Nouvelle proposition : ${job}`
  },
  /** The body's lines, blank lines between them; `job` and `score` when there are some */
  text: {
    en: ({ job, score, link }: ProposalEmailText) =>
      [
        'A recruiter sent you a proposal from your page for recruiters on Portfolio.',
        [job && `Job: ${job}`, score !== undefined && `Score against your criteria: ${score}/100`].filter(Boolean).join('\n'),
        `See who sent it and reply:\n${link}`,
        'You get this email because you have a portfolio on Portfolio. You can turn these emails off on that same page.'
      ]
        .filter(Boolean)
        .join('\n\n'),
    fr: ({ job, score, link }: ProposalEmailText) =>
      [
        'Un recruteur vous a envoyé une proposition depuis votre page recruteurs sur Portfolio.',
        [job && `Offre : ${job}`, score !== undefined && `Note selon vos critères : ${score}/100`].filter(Boolean).join('\n'),
        `Voir qui l'a envoyée et répondre :\n${link}`,
        'Vous recevez cet e-mail car vous avez un portfolio sur Portfolio. Vous pouvez désactiver ces e-mails sur cette même page.'
      ]
        .filter(Boolean)
        .join('\n\n')
  }
});

export interface ProposalEmailText {
  job?: string;
  /** Out of 100 */
  score?: number;
  /** "Proposals received" on the site */
  link: string;
}
