# Developer Guidelines

These conventions keep the codebase consistent. ESLint enforces most formatting rules; run `npm run lint` to check.

## Naming
- Use `PascalCase` for classes, and `camelCase` for variables, functions, methods and properties.
- Start boolean names with a word like `is`, `has`, `was` or `should`, and name them for the true state:
    - `isActive`, not `active`
    - `wasProcessed`, not `processed`
    - `isCompleted`, not `isNotCompleted`

## Code structure
- Put a class's constructor first, above its properties and methods.
- Give every import its own line:

    ```typescript
    // incorrect
    import { A, B } from 'somewhere';
    import { C } from 'c'; import { D } from 'd';

    // correct
    import {
        A,
        B
    } from 'somewhere';
    import { C } from 'c';
    import { D } from 'd';
    ```

## Pull requests
- `npm run lint` and `npm run build` must pass with no errors.
- Include unit tests that prove the new or changed behavior works. For a bug fix, add a test that fails without the fix. Tests also catch regressions in future changes.
- If you add or change a setting or launch option, give it a clear `description` in `package.json`. The [settings reference](../extension-settings.md) is generated from it, and CI fails if one is missing.

Thanks for contributing!
