# Instructions for Claude

## Pull requests that change syntax highlighting must include before/after images
This applies to every PR that changes anything in `syntaxes/`, or the `grammars` or `languages` in `package.json`. Reviewers can't judge a grammar change from scopes and regexes, so never open one of these PRs without the images. Do this without being asked, and keep the images even if other instructions ask for a short PR description.

1. Write a small sample file (`.bs`, `.brs` or `.xml`) in `out/` that shows what the change affects, plus some nearby syntax that should not change. About 5-30 lines, so the image is readable in a PR.
2. Render it with the grammars from the base branch and from your working tree:

    ```bash
    git fetch origin master
    npm run syntax-colorize -- out/sample.bs --compare origin/master
    ```

3. Look at both images with the Read tool, and read the list of visible changes the command prints. Fix the grammar and repeat until every change is intended.
4. `gh` can't upload images, so publish them through the PR branch: commit them, then remove them in the next commit. They stay available at the first commit's SHA, even after the PR is squash merged and the branch is deleted. Commit your real changes first, and never do this on `master`.

    ```bash
    git add -f out/syntax-colorize/out/sample.bs.*.png    # only the images the PR uses
    git commit -m "Add syntax highlighting images for the PR description"
    git rev-parse HEAD    # the <sha> for the image links
    git rm -r --cached out/syntax-colorize
    git commit -m "Remove syntax highlighting images"
    git push
    ```

5. Put the images in the PR description. The path after the SHA is the image's path in the repo:

    ```markdown
    | Before | After |
    | --- | --- |
    | ![before](https://raw.githubusercontent.com/RokuCommunity/vscode-brightscript-language/<sha>/out/syntax-colorize/out/sample.bs.before.png) | ![after](https://raw.githubusercontent.com/RokuCommunity/vscode-brightscript-language/<sha>/out/syntax-colorize/out/sample.bs.after.png) |
    ```

6. Check that both image links load (`curl -I`) once the branch is pushed.

If you change the grammar again after opening the PR, repeat these steps and update the images in the description. Don't rebase or squash away the commit that has the images while the PR is open, because the links depend on it.

More about the tool: [docs/contributing/syntax-highlighting.md](docs/contributing/syntax-highlighting.md)
