import { useRef, useEffect } from 'react';
import { X } from 'lucide-react';
import { avatarCount, type Member } from '@/lib/travel-groups';

// Append only. Group records store the index of the chosen sticker.
const friends = [
  ['고래', 'Whale', '#92bcea', 'whale'],
  ['수달', 'Otter', '#bc855f', 'round'],
  ['펭귄', 'Penguin', '#455364', 'bird'],
  ['카피바라', 'Capybara', '#d49b60', 'round'],
  ['고양이', 'Cat', '#f2bc75', 'point'],
  ['토끼', 'Bunny', '#fffaf4', 'long'],
  ['곰', 'Bear', '#ac7553', 'round'],
  ['판다', 'Panda', '#fffdf6', 'round'],
  ['여우', 'Fox', '#ef9350', 'point'],
  ['병아리', 'Chick', '#ffdb74', 'bird'],
  ['코알라', 'Koala', '#a9b4bf', 'round'],
  ['강아지', 'Puppy', '#fff2cc', 'flop'],
  ['물개', 'Seal', '#e5f4fc', 'seal'],
  ['개구리', 'Frog', '#a1d894', 'frog'],
  ['돼지', 'Piglet', '#ffb2b9', 'point'],
  ['햄스터', 'Hamster', '#e5b276', 'round'],
  ['호랑이', 'Tiger', '#ffaf48', 'round'],
  ['북극곰', 'Polar bear', '#fffefa', 'round'],
  ['너구리', 'Raccoon', '#9c999c', 'point'],
  ['양', 'Sheep', '#fffcf1', 'wool'],
  ['부엉이', 'Owl', '#aa7961', 'point'],
  ['쥐', 'Mouse', '#b2acc4', 'round'],
  ['오리', 'Duck', '#fff9e4', 'bird'],
  ['사자', 'Lion', '#ffc66b', 'mane'],
];
if (friends.length !== avatarCount)
  throw new Error('Avatar catalog size mismatch');
export function Animal({ index: i }: { index: number }) {
  const [, , fur, shape] = friends[i] ?? friends[0];
  const ink = '#393138',
    cream = '#fff5e1',
    pink = '#f39c98';
  const bird = shape === 'bird' || i === 20;
  const bg = ['#ffecd1', '#d6f2ed', '#fbe1eb', '#dceaff', '#e2f3cf', '#ede4fc'][
    i % 6
  ];
  const sides = [-1, 1];
  return (
    <svg
      className="mg-animal"
      aria-hidden="true"
      viewBox="0 0 52 52"
      fill={fur}
      stroke={ink}
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="26" cy="26" r="26" fill={bg} stroke="none" />
      {i === 0 ? (
        <g>
          <path
            d="M26 13Q25 5 18 7M27 12Q29 5 34 8"
            fill="none"
            stroke="#5a98cf"
            strokeWidth="3"
          />
          <path d="M5 32C4 17 21 11 33 21Q38 26 41 26Q38 20 42 18Q46 20 45 25Q51 24 49 28Q47 32 42 31C34 41 8 44 5 32Z" />
          <path d="M7 35Q17 26 34 37Q15 43 7 35Z" fill={cream} />
          <path d="M30 32Q41 39 31 40L27 37" />
          <circle cx="12" cy="29" r="1.4" fill={ink} />
          <circle cx="27" cy="29" r="1.4" fill={ink} />
        </g>
      ) : (
        <>
          {shape === 'mane' && <circle cx="26" cy="28" r="22" fill="#cc7844" />}
          {sides.map((d) => (
            <g key={d} transform={d === 1 ? '' : 'translate(52 0) scale(-1 1)'}>
              {shape === 'round' && (
                <>
                  <circle
                    cx="13"
                    cy="17"
                    r={i === 21 || i === 10 ? 9 : i === 3 ? 4 : 6.4}
                    fill={i === 7 ? ink : fur}
                  />
                  <circle
                    cx="13"
                    cy="17"
                    r={i === 21 ? 5 : 3}
                    stroke="none"
                    fill={i === 7 ? ink : pink}
                  />
                </>
              )}
              {shape === 'point' && (
                <>
                  <path d="M9 26Q6 9 10 8Q15 8 23 17Z" />
                  <path d="M12 20L11 12L18 17Z" fill={pink} stroke="none" />
                </>
              )}
              {shape === 'long' && (
                <>
                  <ellipse
                    cx="18"
                    cy="14"
                    rx="5.5"
                    ry="11"
                    transform="rotate(-16 18 14)"
                  />
                  <path d="M17 9L19 16" stroke={pink} strokeWidth="3" />
                </>
              )}
              {shape === 'wool' && (
                <ellipse cx="10" cy="25" rx="6" ry="4" fill="#9c7964" />
              )}
            </g>
          ))}
          <path
            d={
              i === 2
                ? 'M8 32C7 1 45 1 44 32Q43 45 26 45Q8 45 8 32Z'
                : 'M7 31C8 7 43 7 45 31C46 48 6 48 7 31Z'
            }
          />
          {i === 19 && (
            <path d="M11 23Q5 15 15 14Q16 6 24 10Q31 4 35 13Q46 13 41 23Q35 27 30 22Q25 28 20 22Q14 26 11 23Z" />
          )}
          {i === 16 && (
            <path
              d="M22 14L26 22L30 14M8 28L14 30L8 32M44 28L38 30L44 32"
              stroke="none"
              fill={ink}
            />
          )}
          {i === 18 && (
            <path
              d="M9 26Q26 22 43 26Q39 39 26 31Q13 39 9 26Z"
              fill="#5e5154"
              stroke="none"
            />
          )}
          {[1, 8, 15].includes(i) && (
            <path
              d="M9 34Q18 37 26 27Q34 37 43 34Q37 47 16 41Z"
              fill={cream}
              stroke="none"
            />
          )}
          {sides.map((d) => (
            <g key={d} transform={d === 1 ? '' : 'translate(52 0) scale(-1 1)'}>
              {shape === 'flop' && (
                <path d="M17 17C8 10 0 32 8 33Q14 33 17 17Z" fill="#b47752" />
              )}
              {i === 13 && <path d="M8 24C4 10 21 8 21 19" />}
              {(i === 2 || i === 20 || i === 7) && (
                <ellipse
                  cx="18"
                  cy="29"
                  rx={i === 7 ? 5 : 8}
                  ry={i === 7 ? 6 : 10}
                  transform="rotate(15 18 29)"
                  fill={i === 7 ? ink : cream}
                  stroke="none"
                />
              )}
              <ellipse
                cx="17"
                cy={i === 13 ? 19 : 28}
                rx="2"
                ry="2.6"
                fill={i === 7 ? 'white' : ink}
                stroke="none"
              />
              <ellipse
                cx="14"
                cy="33"
                rx="3"
                ry="1.7"
                stroke="none"
                fill={pink}
              />
              {(i === 4 || i === 12 || i === 1) && (
                <path d="M11 32L5 31M11 35L6 36" strokeWidth="1.2" />
              )}
            </g>
          ))}
          {bird ? (
            <path
              d={
                i === 22
                  ? 'M17 33Q26 26 35 33Q27 40 17 33Z'
                  : 'M21 32L26 29L31 32L26 36Z'
              }
              fill="#ffab4b"
            />
          ) : i === 14 ? (
            <>
              <ellipse cx="26" cy="34" rx="7" ry="5" fill="#f68d97" />
              <path d="M24 33V35M28 33V35" />
            </>
          ) : i === 13 ? (
            <path d="M17 30Q26 38 35 30" fill="none" />
          ) : (
            <>
              {[3, 6, 17, 23].includes(i) && (
                <ellipse
                  cx="26"
                  cy="34"
                  rx={i === 3 ? 9 : 7}
                  ry="6"
                  fill={i === 3 ? '#956145' : cream}
                  stroke="none"
                />
              )}
              <ellipse
                cx="26"
                cy="31"
                rx={i === 10 ? 4 : 2.5}
                ry={i === 10 ? 5 : 1.5}
                fill={i === 21 ? pink : ink}
              />
              <path
                d="M26 32V34Q23 38 21 35M26 34Q29 38 31 35"
                fill="none"
                strokeWidth="1.4"
              />
            </>
          )}
        </>
      )}
    </svg>
  );
}
export function AnimalPicker({
  members,
  me,
  busy,
  t,
  select,
  close,
}: {
  members: Member[];
  me: Member;
  busy: boolean;
  t: (ko: string, en: string) => string;
  select: (id: number) => Promise<void>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  const used = new Set(
    members.filter((m) => m.id !== me.id).map((m) => m.avatar),
  );
  return (
    <dialog
      ref={dialog}
      className="mg-animals"
      aria-label={t('내 캐릭터 고르기', 'Choose your avatar')}
      onCancel={close}
    >
      <div className="mg-row">
        <strong>{t('내 캐릭터 고르기', 'Choose your avatar')}</strong>
        <button
          type="button"
          className="mg-icon"
          aria-label={t('닫기', 'Close')}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="mg-animal-grid">
        {friends.map(([ko, en], id) => (
          <button
            type="button"
            key={ko}
            title={t(ko, en)}
            disabled={busy}
            aria-pressed={id === me.avatar}
            onClick={() => (id === me.avatar ? close() : void select(id))}
          >
            <Animal index={id} />
            {t(ko, en)}
            {used.has(id) && <small>{t('사용 중', 'In use')}</small>}
          </button>
        ))}
      </div>
    </dialog>
  );
}
