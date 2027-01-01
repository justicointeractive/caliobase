import { faExternalLinkSquare } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { get } from 'lodash';
import { useCallback, useRef, useState } from 'react';
import { useHref, useNavigate, useParams } from 'react-router-dom';
import { useAsyncEffectState } from 'use-async-effect-state';
import { ConfirmButton } from '../components/ConfirmButton';
import { useContentType } from '../hooks/useContentType';
import { assert } from '../lib/assert';
import { getEntityTag, getResponseStatus } from '../lib/errorResponse';
import { focusRing } from '../lib/focusRing';
import { isSameValue } from '../lib/isSameValue';
import { RecordConflictError } from '../lib/saveProblem';
import { FocusView } from '../patterns/FocusView';
import { RecordEditor } from '../patterns/RecordEditor';
import { FullHeightLoader } from './FullScreenLoader';

type EditableItem = { id?: string };

type LoadedRecord =
  | { status: 'ready'; item: EditableItem }
  | { status: 'missing' | 'failed' };

export function DetailView() {
  const { contentType, itemId } = useParams();
  assert(contentType);

  const [createdItemId, setCreatedItemId] = useState<string>();

  return (
    <RecordView
      key={`${contentType}/${itemId ?? 'create'}`}
      contentType={contentType}
      itemId={itemId}
      isJustCreated={itemId != null && itemId === createdItemId}
      onCreated={setCreatedItemId}
    />
  );
}

function RecordView({
  contentType,
  itemId,
  isJustCreated,
  onCreated,
}: {
  contentType: string;
  itemId?: string;
  isJustCreated: boolean;
  onCreated: (id: string) => void;
}) {
  const navigate = useNavigate();
  const latestUrl = useHref('.');

  const entityTagRef = useRef<string>();
  const createdIdRef = useRef<string>();

  const {
    contentTypeApi,
    fields,
    createInstance,
    saveRecord,
    label: { singular, plural },
    accessories,
    frontEndUrl,
  } = useContentType(contentType);

  // A renewed sign-in changes the API object. That must not load the record
  // again, because it would replace what the person typed.
  const [record, setRecord, { reload }] = useAsyncEffectState<
    undefined,
    LoadedRecord
  >(
    undefined,
    async (signal) => {
      if (itemId == null) {
        return { status: 'ready', item: createInstance() };
      }
      try {
        const response = await contentTypeApi.findOne(itemId, { signal });
        const { item } = response.data;
        entityTagRef.current = getEntityTag(response);
        return item ? { status: 'ready', item } : { status: 'missing' };
      } catch (error) {
        if (!signal.aborted) {
          console.error(error);
        }
        return { status: 'failed' };
      }
    },
    [itemId]
  );

  const loadAgain = useCallback(() => {
    setRecord(undefined);
    reload();
  }, [reload, setRecord]);

  const navigateToList = useCallback(() => {
    void navigate('./..');
  }, [navigate]);

  const save = async (item: EditableItem) => {
    if (item.id == null) {
      const created = await saveRecord(item);
      createdIdRef.current = created.item?.id;
      return;
    }

    try {
      const updated = await saveRecord(item, entityTagRef.current);
      if (updated.item == null) {
        throw new RecordConflictError('deleted');
      }
      entityTagRef.current = updated.entityTag;
    } catch (error) {
      if (getResponseStatus(error) !== 412) {
        throw error;
      }
      entityTagRef.current = await acceptEarlierSave(item.id, item);
    }
  };

  /**
   * After a refused save, checks whether the stored record already holds these
   * values. That happens when an earlier save arrived but its reply was lost.
   */
  const acceptEarlierSave = async (id: string, item: object) => {
    const response = await contentTypeApi.findOne(id);
    const stored = response.data.item;
    if (stored == null) {
      throw new RecordConflictError('deleted');
    }
    const isStored = fields.every(({ property }) =>
      isSameValue(get(stored, property), get(item, property))
    );
    if (!isStored) {
      throw new RecordConflictError('changed');
    }
    return getEntityTag(response);
  };

  const openCreatedItem = () => {
    if (createdIdRef.current != null) {
      onCreated(createdIdRef.current);
      void navigate(`./../${createdIdRef.current}`, { replace: true });
    }
  };

  if (record?.status !== 'ready') {
    return (
      <FocusView
        onGoBack={navigateToList}
        preTitle="Content Management"
        title={plural}
        buttons={[]}
      >
        {record == null ? (
          <FullHeightLoader className="min-h-[100px]" />
        ) : (
          <div
            role="alert"
            className="grid justify-items-start gap-3 rounded bg-gray-50 p-3 shadow-lg"
          >
            <p>
              {record.status === 'missing'
                ? `This ${singular.toLowerCase()} can’t be found. It may have been deleted.`
                : `This ${singular.toLowerCase()} couldn’t be opened. Check your internet connection, then try again.`}
            </p>
            {record.status === 'failed' && (
              <button
                type="button"
                className={clsx(
                  'rounded bg-indigo-600 px-4 py-2 text-sm font-bold text-white',
                  focusRing
                )}
                onClick={loadAgain}
              >
                Try again
              </button>
            )}
          </div>
        )}
      </FocusView>
    );
  }

  const getFrontEndUrl = frontEndUrl?.item;

  return (
    <RecordEditor
      initialItem={record.item}
      isJustSaved={isJustCreated}
      fields={fields}
      recordName={singular}
      preTitle="Content Management"
      title={plural}
      accessories={({ item }) => accessories?.({ item })}
      onGoBack={navigateToList}
      onSave={save}
      onSaved={openCreatedItem}
      onShowLatest={loadAgain}
      latestUrl={latestUrl}
      buttonsBeforeSave={({ item: { id }, discardChanges }) => [
        id == null ? null : (
          <ConfirmButton
            className="border-red-700 bg-transparent text-red-700"
            onConfirmedClick={async () => {
              await contentTypeApi.remove(id);
              discardChanges();
              navigateToList();
            }}
          >
            Delete
          </ConfirmButton>
        ),
      ]}
      buttonsAfterSave={({ item }) => [
        getFrontEndUrl ? (
          <a
            className={clsx(item.id ? '' : 'opacity-25')}
            href={item.id && getFrontEndUrl(item)}
            target="_blank"
            rel="noopener"
            aria-label={`View this ${singular.toLowerCase()} on the website`}
          >
            <FontAwesomeIcon icon={faExternalLinkSquare} />
          </a>
        ) : null,
      ]}
    />
  );
}
