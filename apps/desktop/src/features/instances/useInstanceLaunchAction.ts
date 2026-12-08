import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fledgeApi } from '../../api/fledgeApi'
import { startLogin } from '../auth/loginAction'
import { sessionQueryOptions } from '../auth/sessionCache'
import { useInstanceCreateStore, useLaunchStore, useUiStore } from '../../stores/appStores'

/** インスタンスに対して今できる「起動系」の操作 */
export type InstanceLaunchMode =
  /** 作成中・起動準備中（押せない） */
  | 'busy'
  /** 実行中（ゲームを終了） */
  | 'stop'
  /** アカウントが無い / 期限切れ（ログインへ） */
  | 'login'
  /** 起動できる */
  | 'play'

/**
 * 起動 / 終了 / ログインを 1 つの操作として扱う（右クリックメニューなどボタン以外の入口用）。
 * 起動ボタン（InstanceLaunchButton）と同じ条件・同じ呼び出しで動く。
 */
export function useInstanceLaunchAction(instanceId: string) {
  const queryClient = useQueryClient()
  const authStatus = useUiStore((s) => s.authStatus)
  const account = useQuery({
    queryKey: ['session'],
    ...sessionQueryOptions,
    queryFn: () => fledgeApi.auth.session(),
    select: (d) => d.account,
  }).data
  const creating = useInstanceCreateStore((s) => Boolean(s.creatingIds[instanceId]))
  const state = useLaunchStore((s) => s.byProfileId[instanceId]?.state ?? 'idle')
  const sessionId = useLaunchStore((s) => s.byProfileId[instanceId]?.sessionId)

  const busy = creating || state === 'preparing' || state === 'launching'
  const needsLogin = !account || authStatus === 'expired' || authStatus === 'logging_in'
  const mode: InstanceLaunchMode = busy
    ? 'busy'
    : state === 'running'
      ? 'stop'
      : needsLogin
        ? 'login'
        : 'play'
  const disabled = mode === 'busy' || (mode === 'login' && authStatus === 'logging_in')

  const run = async () => {
    if (mode === 'play') {
      await fledgeApi.settings.set({
        selectedInstanceId: instanceId,
        lastPlayedInstanceId: instanceId,
      })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      try {
        await fledgeApi.launch.start(
          instanceId,
          account?.id ? { accountId: account.id } : undefined,
        )
        await queryClient.invalidateQueries({ queryKey: ['instances'] })
      } catch {
        // 状態イベントで通知
      }
    } else if (mode === 'stop') {
      await fledgeApi.launch.kill(sessionId)
    } else if (mode === 'login') {
      await startLogin(queryClient)
    }
  }

  return { mode, disabled, run }
}
