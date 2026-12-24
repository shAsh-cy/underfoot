# 0032: When the Action writes a comment

The specification says that the Action exits at once when no lockfile changed, that an older comment is updated when nothing is left to say, and that the token is used for at most three requests. The first two contradict each other, because an older comment is only found by a request.

Decisions:

1. When no lockfile changed, the Action makes one request to look for an older comment. If there is one, it is updated. If there is none, nothing is written.
2. When packages changed and none of them was compared, for example because the code imports none, the report goes to the job summary only. A new comment would say nothing that helps with the pull request. An older comment is still updated.
3. The comment is ours when it starts with the marker and its author has the type `Bot`. A person can write the marker too, and that comment must not be changed. With a personal access token as `github-token`, the author is a person, so every run would add a comment. The input is meant for the token of the workflow.
4. Two pages of 100 comments are searched. With the request that writes, that makes three. On a pull request with more than 200 comments before ours, a second comment can appear.
5. For a pull request from a fork no request is made at all, because its token cannot write.
6. `pull_request_target` is refused with a sentence. It checks out the base branch, so the comparison would be wrong, and its token can do more than this tool needs.
7. A problem with the comment never fails the step, because the report is in the summary. A package that could not be downloaded fails the step only when `fail-on` is set to something other than `never`.
