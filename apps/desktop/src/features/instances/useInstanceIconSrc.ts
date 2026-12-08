import { useQuery } from '@tanstack/react-query'
import type { InstanceProfile } from '@fledge/shared'
import { fledgeApi } from '../../api/fledgeApi'

export type IconInstance = Pick<InstanceProfile, 'id' | 'iconFile' | 'iconPreset'>

/** カスタム画像アイコン（あれば data URL）。プリセット運用なら null */
export function useInstanceIconSrc(instance: IconInstance | undefined, previewSrc?: string | null) {
  const iconQuery = useQuery({
    queryKey: ['instance-icon', instance?.id, instance?.iconFile],
    queryFn: () => fledgeApi.instances.getIcon(instance!.id),
    enabled: Boolean(instance?.id && instance?.iconFile) && !previewSrc,
    staleTime: 60_000,
    gcTime: 3 * 60_000,
  })
  return previewSrc || iconQuery.data || null
}
