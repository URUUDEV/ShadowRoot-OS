import Image from "next/image";

export function BrandLockup() {
  return (
    <Image
      src="/brand/lockup.svg"
      width={397}
      height={64}
      alt="Shadowroot OS"
      className="block h-auto w-[164px] max-w-full"
      loading="eager"
      unoptimized
    />
  );
}
