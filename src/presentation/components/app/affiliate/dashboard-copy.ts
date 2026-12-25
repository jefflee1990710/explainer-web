import type { getAffiliateDashboardData } from '@/presentation/actions/affiliate';

export type Dashboard = Awaited<ReturnType<typeof getAffiliateDashboardData>>;

const en = {
  title: 'Affiliate dashboard', invite: 'Share your referral link',
  intro: 'Earn commission when people sign up through your link and pay for a subscription or top-up.',
  code: 'Referral code', copyError: 'Select the link or code and copy it manually.',
  balance: 'Pending commission', month: 'This month', paid: 'Total paid',
  eligible: 'Minimum reached · Manual payout', cancel: 'Cancel', confirm: 'Confirm request',
  error: 'Unable to confirm the request. Refresh to check its status.',
  people: 'Referrals', all: 'All', tier: 'Tier', empty: 'No referrals in this tier.',
  direct: 'Direct', rates: 'Only subscription and top-up payments earn commission. Spending credits does not.',
  faq: 'How do payouts work?',
};
const traditional: typeof en = {
  title: '推薦計劃', invite: '分享你的推薦連結', intro: '好友透過連結註冊後，訂閱或儲值即可為你帶來佣金。',
  code: '推薦碼', copyError: '請選取連結或推薦碼，手動複製。', balance: '待結佣金', month: '本月佣金', paid: '累計已結',
  eligible: '已達提領門檻 · 人工處理', cancel: '取消', confirm: '確認申請', error: '未能確認申請，請重新整理頁面查看狀態。',
  people: '推薦用戶', all: '全部', tier: '層級', empty: '這一層暫時沒有推薦用戶。', direct: '直接推薦',
  rates: '按每筆訂閱或儲值的實付金額計算。使用點數不會重複計佣。', faq: '提領流程與常見問題',
};
const simplified: typeof en = {
  title: '推荐计划', invite: '分享你的推荐链接', intro: '好友通过链接注册后，订阅或充值即可为你带来佣金。',
  code: '推荐码', copyError: '请选择链接或推荐码，手动复制。', balance: '待结佣金', month: '本月佣金', paid: '累计已结',
  eligible: '已达提现门槛 · 人工处理', cancel: '取消', confirm: '确认申请', error: '未能确认申请，请刷新页面查看状态。',
  people: '推荐用户', all: '全部', tier: '层级', empty: '这一层暂无推荐用户。', direct: '直接推荐',
  rates: '按每笔订阅或充值的实付金额计算。使用点数不会重复计佣。', faq: '提现流程与常见问题',
};

export function dashboardCopy(locale: string) {
  const labels = locale === 'zh-Hant' ? traditional : locale === 'zh-Hans' ? simplified : en;
  return { ...labels, level: (n: number) => labels === en ? `Tier ${n}` : `第 ${n} ${labels.tier[0]}` };
}
