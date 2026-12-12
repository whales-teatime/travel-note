// Postcard scenes share a seasonal palette and use no remote image requests.
export function TripLandscape({
  destination,
  month,
}: {
  destination: string;
  month: number;
}) {
  const sea =
    /부산|제주|여수|속초|강릉|인천|울릉|거제|통영|해운대|오키나와|다낭|발리|하와이|beach|busan|jeju|bali|hawaii|okinawa|da nang/i.test(
      destination,
    );
  const palace =
    /전주|경주|안동|수원|교토|jeonju|gyeongju|andong|suwon|kyoto/i.test(
      destination,
    );
  const city =
    /서울|도쿄|오사카|대전|대구|광주|뉴욕|런던|파리|홍콩|방콕|싱가포르|seoul|tokyo|osaka|new york|london|paris|hong kong|bangkok|singapore/i.test(
      destination,
    );
  const winter = month < 3 || month === 12;
  const [sky, haze, hill, near, tree] = winter
    ? ['#b0d2e8', '#ffede3', '#8daac3', '#ebf6ff', '#537993']
    : month < 6
      ? ['#b9e3ef', '#fff3e9', '#96c6b0', '#85b49b', '#fba6ad']
      : month < 9
        ? ['#77ceef', '#f3f6d7', '#66bcb1', '#438f84', '#226961']
        : ['#ffbf85', '#ffe4b8', '#d59161', '#ac6454', '#f4ac40'];
  return (
    <svg
      className="trip-landscape"
      viewBox="0 0 360 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="360" height="100" fill={sea ? '#9edff7' : sky} />
      <circle cx="260" cy="36" r="22" fill="#fff4ce" />
      <path
        fill="#fff"
        opacity=".73"
        d="M98 30q4-10 14-8q13-21 28 0q11-1 16 8zM291 45q2-7 11-7q10-14 21 0q9 0 12 7z"
      />
      <path
        d="M0 69L70 41 115 62 178 29 225 56 275 47 320 62 360 43V100H0"
        fill={haze}
      />
      <path
        d="M0 77L69 53 116 73 182 45 256 75 320 55 360 64V100H0"
        fill={hill}
      />
      {sea ? (
        <>
          <path fill="#46adc3" d="M0 63H360V100H0z" />
          <path
            d="M230 36V73H206zM234 44V73H252zM199 76H257L248 82H208Z"
            fill="#fffbee"
          />
          <path
            stroke="#d8faff"
            strokeWidth="2"
            d="M55 74h83m25 13h55m18 0h31m21-13h48M96 83h24"
          />
        </>
      ) : (
        <>
          {city && (
            <g fill="#446879">
              {Array.from({ length: 16 }, (_, i) => (
                <rect
                  key={i}
                  x={i * 24}
                  y={35 + ((i * 19) % 37)}
                  width={21}
                  height={62}
                />
              ))}
              <path d="M196 85L206 38H201V29H207L209 5L211 29H217V38H212L222 85Z" />
            </g>
          )}
          {palace && (
            <g fill="#314d55">
              <path d="M150 80V58H242V80ZM142 59Q172 56 196 37Q220 56 250 59L241 64H151ZM161 44L196 26L231 44Z" />
              <path
                stroke="#ffdb99"
                strokeWidth="7"
                d="M165 66v12m15-12v12m16-12v12m16-12v12m15-12v12"
              />
            </g>
          )}
          <path d="M0 78Q75 57 175 81T360 65V100H0" fill={near} />
          {[12, 44, 76, 281, 309, 335, 360].map((x, i) => (
            <g key={x} transform={`translate(${x} ${(i * 7) % 17})`}>
              <path d="M0 53v39" stroke="#4a6264" strokeWidth="3" />
              {winter ? (
                <path fill={tree} d="M-14 72L0 36L14 72Z" />
              ) : (
                <circle cy="60" r={17 + (i % 3) * 3} fill={tree} />
              )}
            </g>
          ))}
        </>
      )}
      <path
        d="M164 16q5 0 7 4q2-4 7-4m6 7q4 0 6 3q2-3 6-3"
        fill="none"
        stroke="#496976"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
