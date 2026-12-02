import Image from 'next/image';
import { useId, useState } from 'react';
import { useFormContext } from 'react-hook-form';

import { centeredPhotoPosition, instagramPhotoCrop } from '@dakly/contracts/instagram-photo-crop';
import type { CreatePostInput } from '@dakly/contracts/social';

type PhotoSize = { width: number; height: number };

type PhotoPreviewProps = {
  photo: { id: string; url: string };
  number: number;
  onCheck: (url: string, result: 'loaded' | 'failed') => void;
};

export function InstagramPhotoPreview({ photo, number, onCheck }: PhotoPreviewProps) {
  const { watch, setValue } = useFormContext<CreatePostInput>();
  const positions = watch('instagramPhotoPositions');
  const position = positions?.[photo.id] ?? centeredPhotoPosition;
  const [size, setSize] = useState<PhotoSize>();
  const { cropped, horizontal, aspectRatio } = previewFrame(size, position);

  function moveCrop(value: number) {
    const ids = watch('mediaFileIds');
    const current = Object.entries(positions ?? {}).filter(([id]) => ids.includes(id));
    setValue(
      'instagramPhotoPositions',
      { ...Object.fromEntries(current), [photo.id]: value },
      {
        shouldDirty: true,
      },
    );
  }

  return (
    <div>
      <div className="relative overflow-hidden" style={{ aspectRatio }}>
        <Image
          src={photo.url}
          alt=""
          fill
          unoptimized
          loading="eager"
          className="object-cover"
          style={{
            objectPosition: horizontal ? `${position}% 50%` : `50% ${position}%`,
          }}
          onLoad={({ currentTarget }) => {
            setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight });
            onCheck(photo.url, 'loaded');
          }}
          onError={() => {
            setSize(undefined);
            onCheck(photo.url, 'failed');
          }}
        />
      </div>
      <div aria-live="polite">
        {cropped && (
          <CropPosition
            number={number}
            axis={horizontal ? 'Horizontal' : 'Vertical'}
            position={position}
            onMove={moveCrop}
          />
        )}
      </div>
    </div>
  );
}

function previewFrame(size: PhotoSize | undefined, position: number) {
  if (!size?.width || !size.height) return { cropped: false, horizontal: false, aspectRatio: 1 };
  const crop = instagramPhotoCrop(size.width, size.height, position);
  const framed = crop ?? size;
  return {
    cropped: Boolean(crop),
    horizontal: framed.width < size.width,
    aspectRatio: framed.width / framed.height,
  };
}

type CropPositionProps = {
  number: number;
  axis: 'Horizontal' | 'Vertical';
  position: number;
  onMove: (value: number) => void;
};

function CropPosition({ number, axis, position, onMove }: CropPositionProps) {
  const description = useId();
  return (
    <div className="space-y-2 bg-warning-soft px-3 py-2 text-sm">
      <p id={description} className="font-medium text-warning">
        Dakly will crop this photo for Instagram. Adjust what stays in frame.
      </p>
      <input
        type="range"
        min={0}
        max={100}
        value={position}
        aria-label={`${axis} crop position for photo ${number}`}
        aria-describedby={description}
        onChange={(event) => onMove(event.currentTarget.valueAsNumber)}
        className="min-h-9 w-full accent-inverse"
      />
    </div>
  );
}
