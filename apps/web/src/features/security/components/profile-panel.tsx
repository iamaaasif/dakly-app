import { LockKeyhole, Shield } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import type { AccountProfile } from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { useSecurityRefresh } from '../hooks/use-security-refresh';
import { DisplayNameForm } from './display-name-form';
import { EmailForm } from './email-form';
import { PasswordForm } from './password-form';
import { ProfileDetails } from './profile-details';
import { SessionDialog } from '@/components/session-dialog';
import { initialsOf } from '@/lib/initials';

function ProfileAvatarHeader({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary-soft text-md font-bold text-action-hover">
        {initialsOf(name)}
      </div>
    </div>
  );
}

const profileEdits = {
  name: { title: 'Edit display name', saved: 'Display name saved.' },
  email: { title: 'Verify account email', saved: 'Email verified.' },
  password: { title: 'Change account password', saved: 'Password saved.' },
};
type ProfileEdit = keyof typeof profileEdits;

export function ProfilePanel({ profile }: { profile: AccountProfile }) {
  const [editing, setEditing] = useState<ProfileEdit>();
  const [saved, setSaved] = useState('');
  const refresh = useSecurityRefresh();
  let emailLabel = 'Add email';
  if (profile.email) emailLabel = profile.isEmailVerified ? 'Change email' : 'Verify email';
  function done() {
    if (editing) setSaved(profileEdits[editing].saved);
    setEditing(undefined);
    void refresh();
  }
  return (
    <section className="space-y-4">
      <Card className="space-y-4">
        <div>
          <h2 className="text-md font-semibold text-text">My profile</h2>
          <p className="text-xs text-text-muted">How you appear in Dakly.</p>
        </div>

        <ProfileAvatarHeader name={profile.name} />

        <ProfileDetails profile={profile} />

        <div className="flex flex-wrap gap-3 border-t border-border pt-4">
          <Button onClick={() => setEditing('name')}>Edit name</Button>
          <Button variant="secondary" onClick={() => setEditing('email')}>
            {emailLabel}
          </Button>
        </div>
      </Card>

      <ProfilePassword profile={profile} onEdit={() => setEditing('password')} />

      {saved ? (
        <p role="status" className="text-sm text-success">
          {saved}
        </p>
      ) : null}
      {editing ? (
        <SessionDialog
          open
          title={profileEdits[editing].title}
          onClose={() => setEditing(undefined)}
        >
          {editing === 'name' && <DisplayNameForm profile={profile} onDone={done} />}
          {editing === 'email' && <EmailForm profile={profile} onDone={done} />}
          {editing === 'password' && <PasswordForm profile={profile} onDone={done} />}
        </SessionDialog>
      ) : null}
    </section>
  );
}

function ProfilePassword({ profile, onEdit }: { profile: AccountProfile; onEdit: () => void }) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-success-soft text-success">
          <LockKeyhole size={17} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-semibold">Password and login</h2>
          <Link
            className="inline-flex min-h-10 items-center gap-1 text-sm text-action underline-offset-2 hover:underline"
            href="/security?tab=two-step"
          >
            <Shield size={14} aria-hidden="true" />
            Two-step verification is {profile.isTotpEnabled ? 'on' : 'off'}
          </Link>
        </div>
      </div>
      <Button variant="secondary" onClick={onEdit}>
        {profile.hasPassword ? 'Change password' : 'Set password'}
      </Button>
    </Card>
  );
}
