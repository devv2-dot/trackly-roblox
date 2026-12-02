"use client";
import { Button, Card, Empty } from "@/components/ui";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <Card><Empty title="Une erreur est survenue" action={<Button onClick={reset}>Réessayer</Button>}>
      Le problème a été journalisé côté serveur. Si ça persiste, vérifie que les migrations Supabase sont bien appliquées.
    </Empty></Card>
  );
}
