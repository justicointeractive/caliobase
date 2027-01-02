import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { concat, of } from 'rxjs';
import { useAsyncEffectState } from 'use-async-effect-state';
import { LoadProblem } from '../components/LoadProblem';
import { ContentTable } from '../components/data/ContentTable';
import { Pagination } from '../components/data/Pagination';
import { useContentType } from '../hooks/useContentType';
import { assert } from '../lib/assert';
import { FocusView } from '../patterns/FocusView';
import { EmptyState } from './EmptyState';
import { FullHeightLoader } from './FullScreenLoader';

export function ListView() {
  const { contentType } = useParams();

  assert(contentType);

  // Each list starts on its own first page.
  return <ContentTypeList key={contentType} contentType={contentType} />;
}

function ContentTypeList({ contentType }: { contentType: string }) {
  const navigate = useNavigate();

  const {
    contentTypeApi,
    fields,
    label: { singular, plural },
    frontEndUrl,
    accessories,
  } = useContentType(contentType);

  const [itemsPerPage, setItemsPerPage] = useState(50);
  const [currentPage, setCurrentPage] = useState(0);

  const [result, , { reload }]: readonly [
    (
      | { list?: { items: { id: string }[]; count?: number }; error?: unknown }
      | undefined
    ),
    (value: undefined) => void,
    { reload: () => void }
  ] = useAsyncEffectState(
    undefined,
    (signal) =>
      concat(
        of(undefined),
        contentTypeApi
          ?.findAll(
            {
              skip: currentPage * itemsPerPage,
              limit: itemsPerPage,
            },
            {
              signal,
            }
          )
          .then(
            (response) => ({ list: response?.data }),
            (error: unknown) => ({ error })
          ) ?? [undefined]
      ),
    [contentTypeApi, itemsPerPage, currentPage],
    contentType
  );
  const list = result?.list;

  return (
    <FocusView
      preTitle="Content Management"
      title={plural}
      accessories={accessories?.({
        items: list?.items ?? [],
      })}
      buttons={[
        <NavLink to="./create" className="flex items-center gap-2">
          <FontAwesomeIcon icon={faPlus} />
          <span className="whitespace-nowrap">Create {singular}</span>
        </NavLink>,
      ]}
    >
      <div className="rounded bg-gray-50 p-3 shadow-lg">
        <div className="grid gap-3">
          {result?.error ? (
            <LoadProblem
              error={result.error}
              name={`these ${plural.toLowerCase()}`}
              onTryAgain={reload}
            />
          ) : list?.items ? (
            list.items.length ? (
              <>
                <ContentTable
                  items={list.items}
                  fields={fields}
                  onEditItem={(item) => navigate(`./${item.id}`)}
                  onViewItem={
                    frontEndUrl?.item &&
                    ((item) => window.open(frontEndUrl?.item?.(item), '_blank'))
                  }
                />
                <Pagination
                  list={list}
                  currentPage={currentPage}
                  itemsPerPage={itemsPerPage}
                  onCurrentPageChange={setCurrentPage}
                  onItemsPerPageChange={setItemsPerPage}
                />
              </>
            ) : (
              <EmptyState
                contentType={contentType}
                onCreateClick={() => navigate('./create')}
              />
            )
          ) : (
            <FullHeightLoader className="min-h-[100px]" />
          )}
        </div>
      </div>
    </FocusView>
  );
}
