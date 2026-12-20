<script lang="ts">
  // Interface à venir (étape 3). Cette page sert seulement à vérifier que le moteur se charge.
  import { Engine, buildDoc, Lexicon, type RuleDef } from './engine';

  const doc = buildDoc([{ role: 'p', text: 'LE bon ſens eſt la choſe du monde la mieux partagée' }]);
  const rules: RuleDef[] = [{ id: 'r1', kind: 'sub', from: 'ſ', to: 's' }];
  const engine = new Engine(doc, rules, new Lexicon([]));
  const count = engine.candidates('r1').items.length;
</script>

<main>
  <h1>Moderniser</h1>
  <p>Le moteur est chargé : la règle « ſ → s » trouve {count} mot(s) dans la phrase d'essai.</p>
  <p>L'interface arrive à l'étape 3.</p>
</main>

<style>
  main { font-family: system-ui, sans-serif; max-width: 40rem; margin: 3rem auto; padding: 0 1rem; color: #1a1c20; }
</style>
