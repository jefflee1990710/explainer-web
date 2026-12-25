"use client";

import Image from "next/image";
import { useState } from "react";

// Large source files can time out in the optimizer. Retry the public original only once.
export function HomePreview({ src, sizes }: { src: string; sizes: string }) {
  const [original, setOriginal] = useState(false);
  return (
    <Image
      src={src}
      alt=""
      fill
      sizes={sizes}
      unoptimized={original}
      onError={() => setOriginal(true)}
      className="object-cover object-[50%_35%] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
    />
  );
}
