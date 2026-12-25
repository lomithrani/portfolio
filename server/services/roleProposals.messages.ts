import { defineMessages } from 'portfolio-common';

/** What the API says of the proposals recruiters send from a page for recruiters */
export const m = defineMessages({
  /** 429: the account sent as many as a day allows (sent again included), whoever they went to */
  tooMany: {
    en: (limit: number) => `You can send at most ${limit} proposals a day: try again tomorrow`,
    fr: (limit: number) => `Vous pouvez envoyer au plus ${limit} propositions par jour : réessayez demain`
  },
  /** 409: removed as the owner read it, while its sender had changed it and sent it again */
  sentAgain: {
    en: 'This proposal was sent again since you read it: read it before you remove it',
    fr: "Cette proposition a été renvoyée depuis que vous l'avez lue : lisez-la avant de la retirer"
  },
  notFound: {
    en: 'This proposal no longer exists',
    fr: "Cette proposition n'existe plus"
  }
});
