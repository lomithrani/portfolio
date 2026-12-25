import { t } from 'elysia';

// PUT /proposals/seen: the owner's list showed what was sent up to `until`,
// the `sentAt` of the latest one it listed
export const roleProposalsSeenRequest = t.Object({
  until: t.String({ format: 'date-time', maxLength: 40 })
});

// PUT /proposals/emails: whether the owner wants an email about each new one
export const proposalEmailsRequest = t.Object({
  on: t.Boolean()
});

// DELETE /proposals/:id: the `sentAt` the owner's list showed for it, so that
// one sent again since is never removed unread
export const roleProposalRemovalRequest = t.Object({
  until: t.String({ format: 'date-time', maxLength: 40 })
});
