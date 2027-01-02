import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { invariant } from 'circumspect';
import clsx from 'clsx';
import { useCallback, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LoadProblem } from '../components/LoadProblem';
import { ModalDialog } from '../components/ModalDialog';
import { PendingButton } from '../components/PendingButton';
import { ContentTable } from '../components/data/ContentTable';
import { RoleDetailEditor } from '../components/data/RoleDetailEditor';
import { useApiContext } from '../context';
import { useUserContext } from '../context/UserContext';
import { useLoaded } from '../hooks/useLoaded';
import { rolesField } from '../lib/commonFields';
import { focusRing } from '../lib/focusRing';
import { getResponseStatus } from '../lib/errorResponse';
import { describeActionProblem } from '../lib/loadProblem';
import { touchTarget } from '../lib/touch';
import { CaliobaseMemberInvitationToken } from '../lib/types';
import { FocusView } from '../patterns/FocusView';
import { RecordEditor } from '../patterns/RecordEditor';

export function OrganizationMemberListView() {
  const navigate = useNavigate();
  const { userOrgApi } = useUserContext();
  const memberFields =
    useApiContext().caliobaseUiConfiguration.getBuiltInFields(
      'organization-member'
    );

  const {
    value: items,
    error,
    loadAgain,
  } = useLoaded(
    async (signal) => {
      return (
        await userOrgApi?.organization.listMembers({
          signal,
        })
      )?.data.map((member) => ({
        id: `${member.organizationId}:${member.userId}`,
        ...member,
      }));
    },
    [userOrgApi]
  );

  const [showCreateInvitationDialog, setShowCreateInvitationDialog] =
    useState(false);

  const handleCreateInvitation = useCallback(async () => {
    setShowCreateInvitationDialog(true);
  }, []);

  return (
    <>
      {showCreateInvitationDialog && (
        <ModalDialog open={true} setOpen={setShowCreateInvitationDialog}>
          <div className="w-[500px] max-w-full">
            <InviteUserView
              onClose={() => setShowCreateInvitationDialog(false)}
            />
          </div>
        </ModalDialog>
      )}
      <FocusView
        preTitle="User Management"
        title="Users"
        buttons={[
          <button onClick={handleCreateInvitation}>Create Invitation</button>,
        ]}
      >
        <div className="rounded bg-gray-50 p-3 shadow-lg">
          {error != null && (
            <LoadProblem
              error={error}
              name="this website’s users"
              onTryAgain={loadAgain}
            />
          )}
          {items && (
            <ContentTable
              items={items}
              fields={memberFields}
              onEditItem={(item) => navigate(`./${item.id}`)}
            />
          )}
        </div>
      </FocusView>
    </>
  );
}

export function OrganizationMemberDetailView() {
  const navigate = useNavigate();
  const { userOrgApi } = useUserContext();
  const { orgUserId } = useParams();
  const memberFields =
    useApiContext().caliobaseUiConfiguration.getBuiltInFields(
      'organization-member'
    );

  invariant(orgUserId);

  const [orgId, userId] = orgUserId.split(':');

  const {
    value: item,
    error,
    loadAgain,
  } = useLoaded(
    async (signal) => {
      if (userOrgApi == null) {
        return undefined;
      }

      const { data: member } = await userOrgApi.organization.getMember(userId, {
        signal,
      });

      invariant(member);

      return { id: `${member?.organizationId}_${member?.userId}`, ...member };
    },
    [userId]
  );

  const navigateToList = useCallback(() => {
    void navigate('./..');
  }, [navigate]);

  if (item == null) {
    return (
      <FocusView
        onGoBack={navigateToList}
        preTitle="User Management"
        title="Users"
        buttons={[]}
      >
        {error != null && (
          <div className="rounded bg-gray-50 shadow-lg">
            <LoadProblem
              error={error}
              name="this user"
              onTryAgain={loadAgain}
            />
          </div>
        )}
      </FocusView>
    );
  }

  return (
    <RecordEditor
      initialItem={item}
      fields={memberFields}
      recordName="User"
      preTitle="User Management"
      title="Users"
      onGoBack={navigateToList}
      onSave={async (member) => {
        invariant(userOrgApi);
        await userOrgApi.organization.updateMember(member.userId, {
          roles: member.roles,
        });
      }}
      onSaved={navigateToList}
    />
  );
}

function InviteUserView(props: { onClose: () => void }) {
  const { caliobaseUiConfiguration } = useApiContext();
  const { userOrgApi } = useUserContext();

  const [roles, setRoles] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();

  const [invitations, setInvitations] = useState<
    CaliobaseMemberInvitationToken[]
  >([]);

  const handleCreateInvitation = useCallback(async () => {
    invariant(userOrgApi);
    setProblem(undefined);
    try {
      const { data: invitation } =
        await userOrgApi.organization.createInvitation({
          roles,
        });
      setInvitations((invitations) => [...invitations, invitation]);
    } catch (err) {
      setProblem(
        getResponseStatus(err) === 400
          ? 'Choose at least one role, then try again.'
          : describeActionProblem(err).message
      );
      throw err;
    }
  }, [roles, userOrgApi]);

  return (
    <div className="grid grid-cols-1 gap-3">
      <h3 className="text-xl font-bold">Create one-time-use invitation link</h3>
      <h4>Grant the user these roles:</h4>
      <RoleDetailEditor
        item={{}}
        value={roles}
        onChange={setRoles}
        field={rolesField}
        isValid
      />
      <PendingButton
        className={clsx(
          `rounded border px-4 py-2 text-sm font-bold`,
          'border-indigo-600 bg-indigo-600 text-white',
          touchTarget,
          focusRing
        )}
        onClick={handleCreateInvitation}
      >
        Create Invitation Link
      </PendingButton>
      {problem && (
        <p role="alert" className="font-bold text-red-700">
          The invitation wasn’t created. {problem}
        </p>
      )}
      <div>
        {invitations.map((invitation) => (
          <div key={invitation.token}>
            <CopyValueButton
              value={getInvitationLink(invitation, caliobaseUiConfiguration)}
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        className={clsx(
          'justify-self-end rounded border border-gray-400 px-4 py-2 text-sm font-bold text-gray-700',
          touchTarget,
          focusRing
        )}
        onClick={props.onClose}
      >
        Close
      </button>
    </div>
  );
}

function getInvitationLink(
  invitation: CaliobaseMemberInvitationToken,
  caliobaseUiConfiguration: ReturnType<
    typeof useApiContext
  >['caliobaseUiConfiguration']
) {
  return caliobaseUiConfiguration.createUiUrl(
    `/invitation?token=${invitation.token}`
  );
}

function CopyValueButton(props: { value: string }) {
  const [didCopy, setDidCopy] = useState(false);

  const timeoutRef = useRef(0);

  const copyValueToClipboard = useCallback(async () => {
    await navigator.clipboard.writeText(props.value);
    setDidCopy(true);
    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setDidCopy(false), 1250);
  }, [props.value]);

  return (
    <div className="grid grid-cols-1">
      <button
        className={clsx(
          'group flex min-w-0 items-center rounded border text-xs',
          touchTarget,
          focusRing,
          didCopy ? 'bg-green-50' : 'hover:bg-indigo-50 hover:underline'
        )}
        onClick={copyValueToClipboard}
      >
        <span className="grid flex-1 p-2">
          <span className="w-full overflow-hidden overflow-ellipsis whitespace-nowrap">
            {didCopy ? 'Copied' : props.value}
          </span>
        </span>
        <div
          className={clsx(
            'p-2',
            didCopy
              ? 'bg-green-500'
              : 'group-hover:bg-indigo-600 group-hover:text-white'
          )}
        >
          <FontAwesomeIcon
            className="h-4 w-4"
            icon={didCopy ? faCheck : faCopy}
          />
        </div>
      </button>
    </div>
  );
}
