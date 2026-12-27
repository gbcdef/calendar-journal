import type { Language } from './locale.ts'

export const serverMessages = {
  accountChanged: ['账号已切换，请重新打开日记', 'Account changed. Reopen the entry.'],
  adminRequired: ['需要管理员权限', 'Administrator access is required'],
  anotherTripSaving: [
    '正在保存另一趟旅行，请稍后重试',
    'Another trip is being saved. Try again in a moment.',
  ],
  attachmentChanged: ['附件已有更新，请同步日记', 'Attachment updated. Sync the entry.'],
  attachmentMissing: ['附件缺失', 'Attachment missing'],
  concurrentSave: ['更新正在同步，请重试', 'Changes are syncing. Try again.'],
  dayOneImportFailed: [
    '导入失败，请检查 ZIP 是否完整、包含未加密的 Day One JSON 和支持的媒体格式',
    'Import failed. Check that the ZIP is intact and contains unencrypted Day One JSON and supported media.',
  ],
  dayOneZipRequired: ['请上传一个不超过 8 GiB 的 ZIP 文件', 'Upload a single ZIP file of 8 GiB or less'],
  draftConflict: ['日记已有更新，已保留本机草稿', 'Entry updated. Your local draft was kept.'],
  draftMismatch: ['草稿与日记不匹配', 'The draft does not match the entry'],
  duplicateFile: ['文件内容相同，请去掉重复项', 'Some files have identical contents. Remove duplicates.'],
  duplicateFilename: ['有重名文件，请先区分文件名', 'File names repeat. Give each file a different name.'],
  duplicateNotebook: ['日记本重名', 'A journal with that name already exists'],
  emptyEntry: ['请填写正文或添加媒体', 'Write something or add an attachment'],
  entryChanged: ['日记已有更新，请刷新', 'Entry updated. Refresh the page.'],
  entryDeleted: ['这篇日记已删除', 'This entry has been deleted'],
  entryMissing: ['没有找到日记', 'Entry not found'],
  entryNotInTrash: ['这篇日记已不在垃圾箱中', 'This entry is no longer in Trash'],
  fileMissing: ['文件不存在', 'File not found'],
  gpxFileCount: ['请保留 1 至 100 份 GPX', 'Keep between 1 and 100 GPX files'],
  gpxRequired: ['请上传 GPX 文件', 'Upload GPX files'],
  importArguments: ['需要用户名与 ZIP 路径', 'A username and ZIP path are required'],
  importInProgress: ['已有导入任务', 'An import is already in progress'],
  incorrectPassword: ['当前密码错误', 'Incorrect current password'],
  initialized: ['已有用户', 'Users already exist'],
  invalidArchive: ['请使用 16 GiB 以内的未加密导出包', 'Use an unencrypted export of 16 GiB or less'],
  invalidArguments: ['参数有误', 'Invalid parameters'],
  invalidCredentials: ['用户名或密码不正确', 'Incorrect username or password'],
  invalidDate: ['日期无效', 'Invalid date'],
  invalidEntryDate: ['无法识别日记日期或时区', 'The entry’s date or time zone could not be read'],
  invalidField: ['无效字段', 'Invalid field'],
  invalidForm: ['无效的表单', 'Invalid form'],
  badTrackTime: ['时间无效或缺少时区', 'A track point has an invalid time or is missing its time zone'],
  badLatitude: ['纬度缺失或无效', 'A track point has a missing or invalid latitude'],
  badLongitude: ['经度缺失或无效', 'A track point has a missing or invalid longitude'],
  badCoordinates: ['坐标超出范围', 'Track coordinates are out of bounds'],
  badTrackAccuracy: ['精度无效', 'A track point has invalid accuracy'],
  incompleteGpxUtf16: ['UTF-16 文件不完整', 'The UTF-16 file is incomplete'],
  badGpxUtf16: ['UTF-16 编码无效', 'The UTF-16 encoding is invalid'],
  badGpxEncoding: ['请使用 UTF-8 或带字节序标记的 UTF-16 文件', 'Use UTF-8 or UTF-16 with a byte-order mark'],
  badGpxXml: [
    '无法解析 GPX，请检查格式或是否包含 DTD',
    'Could not read GPX XML. Check its format and remove any DTD.',
  ],
  badGpxVersion: ['需要 GPX 1.1 格式', 'GPX 1.1 is required'],
  longGpxNamespace: ['命名空间过长', 'A GPX namespace declaration is too long'],
  trackPointLimit: [
    '旅行超过 12 万个轨迹点，请分批导入',
    'The trip exceeds 120,000 track points. Import it in smaller batches.',
  ],
  badTrackOrder: ['段内时间倒序', 'Track point times go backwards within a segment'],
  noTrackPoints: ['没有轨迹点', 'No track points found'],
  trackOutputLimit: ['处理结果过大', 'The processed track is too large'],
  invalidGpx: ['GPX 格式无效', 'Invalid GPX format'],
  invalidGpxFilename: [
    '请上传普通 .gpx 文件，文件名不能包含路径或特殊前缀',
    'Use .gpx files with no path or special prefix in the filename',
  ],
  invalidInput: [
    '请检查输入格式、名称和密码长度',
    'Check the input format and the name and password lengths',
  ],
  invalidOrigin: ['无效的请求来源', 'Invalid request origin'],
  invalidTripName: ['旅行名称应为 1 至 60 个可显示的字符', 'Trip names must have 1 to 60 visible characters'],
  mediaIdMismatch: ['附件标识不匹配', 'Attachment IDs do not match'],
  mapUnavailable: ['无法读取行程地图', 'The trip map could not be read'],
  missingDayOneJson: ['未找到 Day One JSON 日记本', 'No Day One JSON journal found'],
  missingRemovedFile: ['找不到要移除的文件', 'Could not find a file marked for removal'],
  notebookMissing: ['日记本不存在', 'Journal not found'],
  notebookNotEmpty: ['只能删除空日记本', 'Only empty journals can be deleted'],
  notebookRequired: ['请选择日记本', 'Choose a journal'],
  originalMismatch: [
    '原件与清单不符，旅行未修改',
    'An original file differs from the manifest. The trip was kept unchanged.',
  ],
  oversizedAttachment: ['附件过大', 'Attachment is too large'],
  oversizedFile: ['文件超过 32 MiB', 'The file exceeds 32 MiB'],
  oversizedJson: ['单份 JSON 过大', 'A JSON file is too large'],
  oversizedRequest: ['请求超过 32 MiB', 'The request exceeds 32 MiB'],
  oversizedTrip: ['每趟旅行不能超过 32 MiB', 'Each trip must be 32 MiB or less'],
  passwordChanged: ['密码已变更，请重新登录', 'Password changed. Sign in again.'],
  placeSearchUnavailable: [
    '地点搜索暂时无法连接，请稍后重试',
    'Place search is unavailable. Try again later.',
  ],
  previewMissing: ['无预览', 'Preview unavailable'],
  rateLimited: ['操作频繁，请稍后再试', 'Too many attempts. Try again later.'],
  serverFailure: ['操作失败，请稍后再试', 'Something went wrong. Try again later.'],
  sessionExpired: ['请重新登录', 'Sign in again'],
  sourceEntryChanged: ['原日记已有更新', 'The original entry has been updated'],
  sourceMediaChanged: [
    '原日记的附件已变更，请检查草稿附件',
    'The original entry’s attachments changed. Check your draft attachments.',
  ],
  staleEntry: ['日记已有更新，请刷新后重试', 'Entry updated. Refresh and try again.'],
  trashChanged: ['垃圾箱已更新，请刷新', 'Trash updated. Refresh the page.'],
  tripChanged: ['旅行已在其他页面修改，请刷新后重试', 'Trip edited elsewhere. Refresh and try again.'],
  tripMissing: ['旅行不存在', 'Trip not found'],
  unsupportedAttachment: ['不支持附件格式', 'Unsupported attachment format'],
  unsupportedMedia: ['不支持此附件格式', 'This attachment format is unsupported'],
  userMissing: ['用户不存在', 'User not found'],
  usernameExists: ['该用户名已存在', 'This username already exists'],
} as const

export type ServerMessage = keyof typeof serverMessages

export function isServerMessage(key: string): key is ServerMessage {
  return Object.hasOwn(serverMessages, key)
}

export function serverText(message: ServerMessage, language: Language) {
  return serverMessages[message][language === 'zh' ? 0 : 1]
}

export class JournalError extends Error {
  readonly statusCode: number
  readonly messageKey: ServerMessage
  readonly detail: string
  constructor(messageKey: ServerMessage, statusCode: number, detail = '') {
    super(serverText(messageKey, 'zh') + detail)
    this.messageKey = messageKey
    this.statusCode = statusCode
    this.detail = detail
  }
}
