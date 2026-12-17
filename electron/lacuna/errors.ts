/** 用户能看懂、能自己修正的错误。命令行入口只打印消息，不打印调用栈。 */
export class LacunaError extends Error {
  override name = 'LacunaError';
}
