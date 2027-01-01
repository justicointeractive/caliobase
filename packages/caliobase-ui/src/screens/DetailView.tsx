import { faExternalLinkSquare } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { get } from 'lodash';
import { useCallback, useRef, useState } from 'react';
import { useHref, useNavigate, useParams } from 'react-router-dom';
import { useAsyncEffectState } from 'use-async-effect-state';
import { useContentType } from '../hooks/useContentType';
import { assert } from '../lib/assert';
import { getEntityTag, getResponseStatus } from '../lib/errorResponse';
import { focusRing } from '../lib/focusRing';
import { isSameValue } from '../lib/isSameValue';
import { RecordRefusedError } from '../lib/recordProblem';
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
    removeRecord,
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
        // It either doesn't exist any more or isn't this person's to change.
        await readStoredRecord(item.id);
        throw new RecordRefusedError('not-allowed');
      }
      entityTagRef.current = updated.entityTag;
    } catch (error) {
      if (getResponseStatus(error) !== 412) {
        throw error;
      }
      const stored = await readStoredRecord(item.id);
      // An earlier save may have arrived although its reply was lost.
      const isSaved = fields.every(({ property }) =>
        isSameValue(get(stored.item, property), get(item, property))
      );
      if (!isSaved) {
        throw createRefusal(stored.entityTag);
      }
      entityTagRef.current = stored.entityTag;
    }
  };

  const remove = async (id: string) => {
    try {
      if (!(await removeRecord(id, entityTagRef.current))) {
        await readStoredRecord(id);
        throw new RecordRefusedError('not-allowed');
      }
    } catch (error) {
      if (getResponseStatus(error) !== 412) {
        throw error;
      }
      const stored = await readStoredRecord(id);
      throw createRefusal(stored.entityTag);
    }
  };

  const readStoredRecord = async (id: string) => {
    const response = await contentTypeApi.findOne(id);
    const { item } = response.data;
    if (item == null) {
      throw new RecordRefusedError('deleted');
    }
    return { item, entityTag: getEntityTag(response) };
  };

  /** A refusal without a newer version means the person lacks permission. */
  const createRefusal = (storedTag: string | undefined) =>
    new RecordRefusedError(
      storedTag === entityTagRef.current ? 'not-allowed' : 'changed'
    );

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
      accessories={(item) => accessories?.({ item })}
      onGoBack={navigateToList}
      onSave={save}
      onSaved={openCreatedItem}
      onShowLatest={loadAgain}
      latestUrl={latestUrl}
      onDelete={itemId == null ? undefined : () => remove(itemId)}
      onDeleted={navigateToList}
      buttonsAfterSave={(item) => [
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
