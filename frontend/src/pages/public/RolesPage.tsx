import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ROLES } from '../../lib/guides';

/** /roller: who does what. General information, open to everyone. */
export function RolesPage() {
  return (
    <>
      <PageHeader title="Kullanıcı Rolleri" description="Her kullanıcı yalnızca kendi görevinin ekranlarını ve verilerini görür." />
      <div className="grid gap-5 lg:grid-cols-2">
        {ROLES.map((r) => (
          <Card key={r.id} className="flex flex-col">
            <CardHeader title={r.title} description={r.about} />
            <CardBody className="flex flex-1 flex-col gap-4 text-sm">
              <ul className="space-y-2">
                {r.does.map((d) => (
                  <li key={d} className="flex gap-2.5 text-ink-700"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{d}</li>
                ))}
              </ul>
              <p className="mt-auto border-t border-line pt-3 text-muted">{r.limits}</p>
              <Link to={`/kilavuz#${r.id}`} className="self-start font-medium text-gold-700 underline-offset-4 hover:underline">{r.title} kılavuzu</Link>
            </CardBody>
          </Card>
        ))}
      </div>
    </>
  );
}
