export function EntryTimeline({ zh }: { zh: boolean }) {
  const steps = zh ? [
    ['領取 US$1 免費額度', '登入或註冊 Scro 並驗證電郵。符合資格的新舊帳戶均可領取 US$1 免費額度，併入一般餘額且無到期日，不參賽也可使用。'],
    ['製作比賽影片', '在 Scro Canvas 製作原創影片。每次執行前先查看預估費用，作品的生成費用合計不可超過 US$1。'],
    ['選取原片並發佈至 X', '在生成影片上按「參加 $100 挑戰」，核對自動帶入的原片及費用。下載原片、複製參賽文案，將同一影片附加到公開 X 貼文並加入 #ScroChallenge。'],
    ['提交貼文連結', '投稿開放期間，登入 scro.io/challenge，在下方表格貼上 X 貼文連結，確認參賽條款後提交。每個帳戶限一份作品。'],
    ['等待審核', '請保持貼文公開。通過審核後，你的作品連結會展示在本頁的「參賽作品」區。'],
  ] : [
    ['Claim US$1 in free credits', 'Sign in or sign up for Scro and verify your email. Eligible accounts, new or existing, can claim US$1 in credits added to their regular balance with no expiry, whether or not they enter the challenge.'],
    ['Create your video', 'Make an original video in Scro Canvas. Check the estimate before each run and keep total generation costs at or below US$1.'],
    ['Select your original and post on X', 'Click Enter $100 Challenge on the generated video. Check the preview and cost, download the original, copy the contest caption and attach the same video to a public X post with #ScroChallenge.'],
    ['Submit your post link', 'While entries are open, sign in at scro.io/challenge. Paste your X post link into the form below, accept the rules and submit. One entry per account.'],
    ['Wait for review', 'Keep your post public. Once approved, your post link will appear in the entry gallery on this page.'],
  ];

  return (
    <section aria-labelledby="entry-steps" className="my-14">
      <h2 id="entry-steps" className="text-2xl font-semibold">{zh ? '如何參賽' : 'How to enter'}</h2>
      <ol className="mt-7 max-w-3xl">
        {steps.map(([title, detail], index) => (
          <li key={title} className="relative pb-8 pl-14 last:pb-0 before:absolute before:inset-y-0 before:left-5 before:w-px before:bg-[#c6f24b]/35 last:before:hidden">
            <span aria-hidden="true" className="absolute left-0 top-0 grid size-10 place-items-center rounded-full border border-[#c6f24b]/60 bg-[#141b10] font-mono text-sm text-[#c6f24b]">0{index + 1}</span>
            <h3 className="pt-1.5 text-lg font-semibold">{title}</h3>
            <p className="mt-2 leading-7 text-white/75">{detail}</p>
            {index === 2 && (
              <figure className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm leading-6">
                <figcaption className="mb-2 text-[#c6f24b]">{zh ? 'X 貼文範例' : 'Example X post'}</figcaption>
                <blockquote className="select-all break-words">I made this AI video with US$1 or less in Scro credits.<br />My entry for the #ScroChallenge<br />Create yours at https://scro.io/challenge</blockquote>
              </figure>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
