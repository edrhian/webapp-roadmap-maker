import { newId, newItem, newRoadmap, type Roadmap, type RoadmapNode } from '../domain/model';

function node(title: string, description: string, subs: string[] = [], url?: string): RoadmapNode {
  return {
    ...newItem(title), description,
    resources: url ? [{ id: newId(), label: 'MDN guide', url }] : [],
    children: subs.map((s) => ({ ...newItem(s), children: [] })),
  };
}

export function sampleRoadmap(): Roadmap {
  return {
    ...newRoadmap('Web Development Basics', 'A sample roadmap. Edit or delete it freely.'),
    tags: ['web', 'sample'],
    nodes: [
      node('Internet', 'How browsers and servers talk to each other.', ['HTTP', 'DNS'], 'https://developer.mozilla.org/en-US/docs/Web/HTTP'),
      node('Frontend', 'Everything that runs in the browser.', ['HTML', 'CSS', 'JavaScript'], 'https://developer.mozilla.org/en-US/docs/Learn_web_development'),
      node('Version Control', 'Track and share changes to your code.', ['Git basics']),
    ],
  };
}
