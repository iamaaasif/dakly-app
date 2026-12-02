import Image from 'next/image';

import eyes from './dakly-brand/eyes.svg';
import letterA from './dakly-brand/letter-a.svg';
import letterD from './dakly-brand/letter-d.svg';
import letterK from './dakly-brand/letter-k.svg';
import letterL from './dakly-brand/letter-l.svg';
import letterY from './dakly-brand/letter-y.svg';
import mark from './dakly-brand/mark.svg';

export function DaklyWordmark() {
  return (
    <span role="img" aria-label="Dakly" className="relative block h-8 w-28 shrink-0">
      <Image src={mark} alt="" width={28} height={28} className="absolute top-0 left-0" />
      <span
        aria-hidden="true"
        className="absolute top-1 left-[6.67px] size-[17.778px] rounded-tl-md rounded-tr-md rounded-br-md bg-surface"
      />
      <Image
        src={eyes}
        alt=""
        width={10}
        height={6}
        className="absolute top-[8.6px] left-[12.8px] -rotate-8"
      />
      <Image
        src={letterD}
        alt=""
        width={17}
        height={21}
        className="absolute top-[3.56px] left-[36.44px]"
      />
      <Image
        src={letterA}
        alt=""
        width={14}
        height={16}
        className="absolute top-[8.69px] left-[55.63px]"
      />
      <Image
        src={letterK}
        alt=""
        width={15}
        height={21}
        className="absolute top-[3.56px] left-[72.89px]"
      />
      <Image
        src={letterL}
        alt=""
        width={4}
        height={21}
        className="absolute top-[3.56px] left-[89.26px]"
      />
      <Image
        src={letterY}
        alt=""
        width={15}
        height={23}
        className="absolute top-[8.89px] left-24"
      />
    </span>
  );
}
