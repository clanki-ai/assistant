import { useId } from "react";

import { describeAnswers, useQuestionForm } from "@clanki/client/questions";
import {
  canAnswer,
  type Question,
  type QuestionAnswer,
  type QuestionPart,
} from "@clanki/contracts/chats/questions";
import { ClankiRequest } from "#/components/chat/ClankiRequest.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type QuestionCardProps = { chatId: string; part: QuestionPart };

export function QuestionCard({ chatId, part }: QuestionCardProps) {
  return canAnswer(part) ? (
    <OpenQuestion chatId={chatId} part={part} />
  ) : (
    <ClosedQuestion part={part} />
  );
}

function OpenQuestion({ chatId, part }: QuestionCardProps) {
  const form = useQuestionForm(chatId, part);

  return (
    <ClankiRequest id={part.id}>
      <Card className="w-full gap-3 rounded-2xl rounded-tl-sm in-[.clanki-request]:ring-0 [--card-spacing:--spacing(4)]">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (form.canSend) {
              form.send();
            }
          }}
        >
          <CardContent className="flex flex-col gap-5">
            {part.questions.map((question, index) => (
              <QuestionField
                key={question.question}
                question={question}
                answer={form.answers[index]}
                isDisabled={form.isSending}
                onToggle={(label) => form.toggle(index, label)}
                onWrite={(text) => form.write(index, text)}
              />
            ))}
            <ErrorAlert title="Could not send your answer" error={form.error} />
          </CardContent>
          <CardFooter className="gap-2">
            <Button type="submit" size="sm" disabled={!form.canSend}>
              Answer
            </Button>
            <Button size="sm" variant="outline" disabled={form.isSending} onClick={form.skip}>
              Skip
            </Button>
          </CardFooter>
        </form>
      </Card>
    </ClankiRequest>
  );
}

type QuestionFieldProps = {
  question: Question;
  answer: QuestionAnswer | undefined;
  isDisabled: boolean;
  onToggle: (label: string) => void;
  onWrite: (text: string) => void;
};

function QuestionField({ question, answer, isDisabled, onToggle, onWrite }: QuestionFieldProps) {
  const name = useId();

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" disabled={isDisabled}>
      <legend className="mb-2 p-0 font-heading text-xl leading-tight font-semibold wrap-anywhere">
        {question.question}
      </legend>
      <div className="divide-y divide-border overflow-hidden rounded-xl bg-muted">
        {question.options.map(({ label, description, isRecommended }) => (
          <label
            key={label}
            className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-sm transition-colors hover:bg-secondary has-checked:bg-secondary pointer-coarse:py-3"
          >
            <input
              type={question.multiSelect ? "checkbox" : "radio"}
              name={name}
              className={cn(
                "mt-0.5 size-4 shrink-0",
                question.multiSelect
                  ? "accent-primary dark:accent-link"
                  : "appearance-none rounded-full border border-control bg-background checked:border-5 checked:border-link",
              )}
              checked={answer?.choices.includes(label) ?? false}
              onChange={() => onToggle(label)}
            />
            <span className="min-w-0 wrap-anywhere">
              {label}
              {isRecommended ? (
                <Badge variant="outline" className="ml-2">
                  Recommended
                </Badge>
              ) : null}
              {description ? (
                <span className="block text-muted-foreground">{description}</span>
              ) : null}
            </span>
          </label>
        ))}
        <Input
          className="h-10 rounded-none rounded-b-xl border-0 px-3 focus-visible:ring-inset"
          aria-label={`Your own answer to: ${question.question}`}
          placeholder="Something else…"
          value={answer?.text ?? ""}
          onChange={(event) => onWrite(event.target.value)}
        />
      </div>
    </fieldset>
  );
}

function ClosedQuestion({ part }: { part: QuestionPart }) {
  const { answers, message } = describeAnswers(part);

  return (
    <dl className="m-0 flex w-full flex-col gap-2 px-1 text-sm md:max-w-[90%] md:px-4">
      {answers.map(({ question, answer }) => (
        <div key={question} className="wrap-anywhere">
          <dt className="text-muted-foreground">{question}</dt>
          {message === null ? (
            <dd className="m-0">
              {answer ?? (
                <span className="text-muted-foreground italic">
                  {part.state === "answered" ? "Skipped" : "Not answered"}
                </span>
              )}
            </dd>
          ) : null}
        </div>
      ))}
      {message === null ? null : (
        <dd className="m-0 whitespace-pre-wrap wrap-anywhere">{message}</dd>
      )}
    </dl>
  );
}
