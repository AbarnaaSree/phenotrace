// The recorded agent run, for the Agent panel's no-key replay. The words come from docs/agent/transcript.md itself
// (imported as text at build time, one source of truth); the tool calls below are turn 1's, with full arguments, and
// replay re-runs them against this tab's graph, so every result shown is computed live.
import transcript from '../../../../../docs/agent/transcript.md?raw';
export interface RecordedCall { name: string; input: Record<string, unknown> }

export const RECORDED_MODEL = 'Claude Sonnet (Claude Code, headless), recorded 2026-12-10';


/** The text between two headings of the transcript, trimmed. */
function section(from: string, to: string): string {
  const a = transcript.indexOf(from);
  const b = transcript.indexOf(to, a + from.length);
  return a < 0 ? '' : transcript.slice(a + from.length, b < 0 ? undefined : b).trim();
}
const quote = (s: string): string => s.replace(/^>\s?/gm, '').trim();

export const TURN1 = quote(section('## Turn 1', '### Tool calls'));
export const TURN1_ANSWER = section("### Agent's answer and question", '## Turn 2');
export const TURN2 = quote(section('## Turn 2', 'No further tool calls'));
export const TURN2_ANSWER = section("### Agent's conclusion", '\u0000');

export const RECORDED_CALLS: RecordedCall[] = [
  {
    "name": "search_phenotypes",
    "input": {
      "text": "small lower jaw"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "hearing loss"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "abnormal ear shape"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "downslanted palpebral fissures"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "abnormal thumb"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "cleft palate"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "cup-shaped ears"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "narrow ear canal"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "absent lower eyelashes"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "sparse lower eyelashes"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "fused thumb bones"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "absent thumb"
    }
  },
  {
    "name": "search_phenotypes",
    "input": {
      "text": "short thumb"
    }
  },
  {
    "name": "rank_diseases",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ]
    }
  },
  {
    "name": "explain_score",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ],
      "disease_id": "ORPHA:245"
    }
  },
  {
    "name": "explain_score",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ],
      "disease_id": "ORPHA:280"
    }
  },
  {
    "name": "findings_to_check",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ]
    }
  },
  {
    "name": "what_if",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172",
        "HP:0000327"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ],
      "flips": [
        {
          "hpo_id": "HP:0000327",
          "to": "excluded"
        }
      ]
    }
  },
  {
    "name": "what_if",
    "input": {
      "observed": [
        "HP:0000347",
        "HP:0000365",
        "HP:0000377",
        "HP:0000494",
        "HP:0001172",
        "HP:0000252"
      ],
      "excluded": [
        "HP:0000175",
        "HP:0000378",
        "HP:0000402",
        "HP:0007646",
        "HP:0007776",
        "HP:0009656",
        "HP:0009777",
        "HP:0009778"
      ],
      "flips": [
        {
          "hpo_id": "HP:0000252",
          "to": "excluded"
        }
      ]
    }
  }
];
