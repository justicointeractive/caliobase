import { nonNull } from 'circumspect';
import { pick } from 'lodash';
import { useCallback } from 'react';
import { useApiContext, useUserContext } from '../context';
import { createInstanceFromFields } from '../lib';
import { getEntityTag } from '../lib/errorResponse';
import { ICaliobaseEntityApi } from '../lib/types';

export function useContentType(contentTypeName: string) {
  const { userOrgApi } = useUserContext();

  const contentTypeDescriptor =
    useApiContext().caliobaseUiConfiguration.getContentType(contentTypeName);

  if (!contentTypeDescriptor) {
    throw new Error(`unknown content type: ${contentTypeName}`);
  }

  const { fields, getApi } = contentTypeDescriptor;

  const contentTypeApi = getApi(userOrgApi) as ICaliobaseEntityApi<{
    id: string;
  }>;

  const createInstance = useCallback(() => {
    return createInstanceFromFields(fields);
  }, [fields]);

  /** Saves a record, and returns it with the tag of its new version. */
  const saveRecord = useCallback(
    async <T extends { id?: string }>({ id, ...item }: T, ifMatch?: string) => {
      const itemFields = pick(
        item,
        fields.map((f) => f.property)
      );
      if (id != null) {
        const response = await contentTypeApi.update(
          id,
          itemFields,
          ifMatch == null ? undefined : { headers: { 'If-Match': ifMatch } }
        );
        return {
          item: response.data.items.find(nonNull),
          entityTag: getEntityTag(response),
        };
      }
      const response = await contentTypeApi.create(itemFields);
      return { item: response.data.item, entityTag: getEntityTag(response) };
    },
    [contentTypeApi, fields]
  );

  const save = useCallback(
    async <T extends { id?: string }>(item: T) => (await saveRecord(item)).item,
    [saveRecord]
  );

  return {
    contentTypeApi,
    ...contentTypeDescriptor,
    createInstance,
    save,
    saveRecord,
  };
}
