import { zodResolver } from '@hookform/resolvers/zod';
import Image from 'next/image';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';

import {
  photoToolsSchema,
  type PhotoToolsInput,
  type PostPhotoResponse,
} from '@dakly/contracts/social';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useEditPostPhoto, usePhotoToolsAvailability } from '../../api/post-photo-tools';
import { useUploadPostPhoto } from '../../api/upload-post-photo';

type PhotoToolsProps = {
  photoId: string;
  productId: string | null;
  onUse: (photo: PostPhotoResponse) => void;
};

export function PostPhotoTools(props: PhotoToolsProps) {
  const availability = usePhotoToolsAvailability();
  return availability.data?.enabled ? <PhotoToolsForm {...props} /> : null;
}

function PhotoToolsForm({ photoId, productId, onUse }: PhotoToolsProps) {
  const form = useForm<PhotoToolsInput>({
    resolver: zodResolver(photoToolsSchema),
    defaultValues: { photoId, shape: 'square', removeBackground: false },
  });
  const edit = useEditPostPhoto();
  const logo = useUploadPostPhoto();
  const problem = logo.error?.message ?? edit.error?.message;
  return (
    <section
      aria-labelledby="photo-tools-heading"
      className="space-y-4 rounded-lg border border-border bg-surface p-4"
    >
      <h3 id="photo-tools-heading" className="font-semibold">
        Photo tools
      </h3>
      <form onSubmit={form.handleSubmit((input) => edit.mutate(input))} className="space-y-4">
        <PhotoOptions form={form} productId={productId} />
        <div className="space-y-2">
          <Label htmlFor="post-photo-logo">Logo (optional)</Label>
          <Input
            id="post-photo-logo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              form.setValue('logoFileId', undefined);
              const [file] = event.currentTarget.files ?? [];
              if (file)
                logo.mutate(file, { onSuccess: ({ id }) => form.setValue('logoFileId', id) });
            }}
          />
        </div>
        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}
        <Button
          type="submit"
          variant="secondary"
          loading={edit.isPending}
          disabled={logo.isPending}
        >
          Preview edits
        </Button>
      </form>
      {edit.data && <EditedPhoto photo={edit.data} onUse={onUse} />}
    </section>
  );
}

function PhotoOptions({
  form,
  productId,
}: {
  form: UseFormReturn<PhotoToolsInput>;
  productId: string | null;
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="post-photo-shape">Size</Label>
        <Controller
          control={form.control}
          name="shape"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="post-photo-shape" onBlur={field.onBlur} ref={field.ref}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="square">Square</SelectItem>
                <SelectItem value="story">Story</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </div>
      <Controller
        control={form.control}
        name="removeBackground"
        render={({ field }) => (
          <Label className="flex items-center gap-2">
            <Checkbox
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            Remove background
          </Label>
        )}
      />
      {productId && (
        <Controller
          control={form.control}
          name="priceProductId"
          render={({ field }) => (
            <Label className="flex items-center gap-2">
              <Checkbox
                checked={field.value === productId}
                onCheckedChange={(checked) => field.onChange(checked ? productId : undefined)}
              />
              Add product price
            </Label>
          )}
        />
      )}
    </div>
  );
}

function EditedPhoto({
  photo,
  onUse,
}: {
  photo: PostPhotoResponse;
  onUse: PhotoToolsProps['onUse'];
}) {
  return (
    <div className="space-y-3">
      <Image
        src={photo.url}
        alt="Edited photo preview"
        width={360}
        height={360}
        unoptimized
        className="max-h-64 w-auto max-w-full rounded-md object-contain"
      />
      <Button type="button" variant="secondary" onClick={() => onUse(photo)}>
        Use edited photo
      </Button>
    </div>
  );
}
