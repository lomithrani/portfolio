import Elysia from 'elysia';
import { userLogged } from './userLogged';
import {
  objectIdParams,
  proposalEmailsRequest,
  roleProposalRemovalRequest,
  roleProposalsSeenRequest
} from '../models/elysia';
import { setProposalEmails } from '../services/proposalEmails';
import type { ProposalEmailsDto } from '../services/proposalEmails';
import {
  markRoleProposalsSeen,
  removeRoleProposal,
  roleProposalsReceived,
  unseenRoleProposals
} from '../services/roleProposals';
import type { RoleProposalsDto } from '../services/roleProposals';

// The proposals recruiters sent the signed-in account from its page for
// recruiters without booking a time (services/roleProposals.ts): what its
// "Proposals received" page lists and its account menu counts. They are sent
// on the meeting step of the hiring journey (POST /workflow/domains/
// :domainName/steps/:stepId, services/workflowSteps/meeting.ts). Each route
// reads the session's own proposals only: another account's answers 404, like
// an unknown id. Registered whatever MATCHING says: nothing of matching.
export const roleProposals = new Elysia()
  .use(userLogged)
  .get('/proposals', async ({ userId }): Promise<RoleProposalsDto> => roleProposalsReceived(userId), {
    detail: { summary: 'What recruiters sent you from your page for recruiters without booking a time, the latest first' }
  })
  .get('/proposals/unseen', async ({ userId }): Promise<{ unseen: number }> => ({ unseen: await unseenRoleProposals(userId) }), {
    detail: { summary: 'How many of the proposals sent to you your list has not shown yet' }
  })
  .put(
    '/proposals/seen',
    async ({ userId, body: { until } }): Promise<{ unseen: number }> => {
      await markRoleProposalsSeen(userId, new Date(until));
      return { unseen: await unseenRoleProposals(userId) };
    },
    {
      body: roleProposalsSeenRequest,
      detail: { summary: 'Mark the proposals sent to you up to `until` as seen' }
    }
  )
  .put(
    '/proposals/emails',
    async ({ userId, body: { on } }): Promise<{ emails: ProposalEmailsDto }> => ({ emails: await setProposalEmails(userId, on) }),
    {
      body: proposalEmailsRequest,
      detail: { summary: 'Turn the emails that tell you of a new proposal on or off' }
    }
  )
  .delete(
    '/proposals/:id',
    async ({ userId, params: { id }, body: { until } }): Promise<{ id: string }> => {
      await removeRoleProposal(userId, id, new Date(until));
      return { id };
    },
    {
      params: objectIdParams,
      body: roleProposalRemovalRequest,
      detail: { summary: 'Remove a proposal sent to you, unless it was sent again since `until`' }
    }
  );
