const width = window.innerWidth;
const height = window.innerHeight - 80;
const columnWidth = 250;
const nodeSpacing = 25;

let nodes = [];
let links = [];
let selectedNode = null;
let levelGroupsCache = null;
let nodeHeightsCache = new Map();

function loadData() {
  const savedData = localStorage.getItem('keywordVisualizerData');
  if (savedData) {
    try {
      const parsedData = JSON.parse(savedData);
      nodes = parsedData.nodes.map(node => ({
        ...node,
        x: node.x || 100,
        y: node.y || 50,
        level: node.level || 0,
        children: [],
        isHidden: node.isHidden || false,
        isCollapsed: node.isCollapsed || false,
        highlighted: false,
        containsHighlighted: false
      }));
      const nodeMap = new Map(nodes.map((node, index) => [node.id, index]));
      parsedData.nodes.forEach((node, index) => {
        if (node.children && node.children.length > 0) {
          nodes[index].children = node.children.map(childIndex => {
            const childNode = nodes.find(n => n.id === parsedData.nodes[childIndex].id);
            return childNode || null;
          }).filter(child => child !== null);
        }
        if (node.parent !== null) {
          const parentIndex = nodeMap.get(parsedData.nodes[node.parent].id);
          if (parentIndex !== undefined) nodes[index].parent = nodes[parentIndex];
        }
      });
      links = parsedData.links.map(link => ({
        source: nodes[nodeMap.get(parsedData.nodes[link.source].id)],
        target: nodes[nodeMap.get(parsedData.nodes[link.target].id)]
      })).filter(link => link.source && link.target);
    } catch (e) {
      console.error('Error parsing localStorage data:', e);
      showNotification('데이터 로드에 실패했습니다.');
      nodes = [];
      links = [];
    }
  }
}

function saveData() {
  const dataToSave = {
    nodes: nodes.map(node => ({
      id: node.id,
      text: node.text,
      x: node.x,
      y: node.y,
      level: node.level,
      parent: node.parent ? nodes.indexOf(node.parent) : null,
      children: node.children.map(child => nodes.indexOf(child)),
      isHidden: node.isHidden,
      isCollapsed: node.isCollapsed
    })),
    links: links.map(link => ({
      source: nodes.indexOf(link.source),
      target: nodes.indexOf(link.target)
    }))
  };
  localStorage.setItem('keywordVisualizerData', JSON.stringify(dataToSave));
}

const linkGenerator = d3.linkHorizontal()
  .x(d => d.x)
  .y(d => d.y);

function positionNodes(affectedLevel = null) {
  const maxLevel = Math.max(...nodes.map(n => n.level), 0);
  const totalWidth = Math.max(2000, (maxLevel + 1) * columnWidth + 100); // 우측 100px 여백

  if (!levelGroupsCache || affectedLevel !== null) {
    levelGroupsCache = Array.from({ length: maxLevel + 1 }, () => []);
    nodes.forEach(node => {
      if (!levelGroupsCache[node.level]) levelGroupsCache[node.level] = [];
      levelGroupsCache[node.level].push(node);
    });

    levelGroupsCache.forEach((group, level) => {
      group.sort((a, b) => {
        if (!a.parent || !b.parent) return a.id - b.id;
        if (a.parent === b.parent) {
          return a.parent.children.indexOf(a) - b.parent.children.indexOf(b);
        }
        return nodes.indexOf(a.parent) - nodes.indexOf(b.parent);
      });
    });
  }

  const visibleNodes = getVisibleNodesAndLinks().visibleNodes;
  if (affectedLevel === null) nodeHeightsCache.clear();
  visibleNodes.forEach(node => {
    if (!nodeHeightsCache.has(node.id) || (affectedLevel !== null && node.level === affectedLevel)) {
      const visibleChildren = (node.children || []).filter(child => !child.isHidden);
      nodeHeightsCache.set(node.id, Math.max(25, nodeSpacing * Math.max(1, visibleChildren.length)));
    }
  });

  let maxY = 50;
  let minY = 50;
  const levelYPositions = Array(maxLevel + 1).fill(50);

  levelGroupsCache.forEach((group, level) => {
    if (group.length === 0 || (affectedLevel !== null && level !== affectedLevel)) return;
    const visibleGroup = group.filter(node => !node.isHidden);
    if (visibleGroup.length === 0) return;

    let currentY = levelYPositions[level];
    visibleGroup.forEach(node => {
      node.x = level * columnWidth + columnWidth / 2;
      node.y = currentY + (nodeHeightsCache.get(node.id) || nodeSpacing) / 2;
      node.y = Math.max(50, node.y);
      currentY += Math.max(nodeSpacing, nodeHeightsCache.get(node.id) || nodeSpacing) + 10;
      maxY = Math.max(maxY, node.y);
      minY = Math.min(minY, node.y);
    });
    levelYPositions[level] = currentY;
  });

  const dynamicHeight = Math.max(height, maxY - minY + 100);
  svg.attr('width', totalWidth);
  svg.attr('height', dynamicHeight);
  svg.attr('viewBox', `0 ${minY - 50} ${totalWidth} ${dynamicHeight}`);
}

function toggleSubtree(node) {
  if (node.children && node.children.length > 0) {
    node.isCollapsed = !node.isCollapsed;
    node.children.forEach(child => child.isHidden = node.isCollapsed);
    node.containsHighlighted = node.isCollapsed && hasHighlightedNodes(node.children);
    levelGroupsCache = null;
    update();
  }
}

function hasHighlightedNodes(nodesList) {
  return nodesList.some(node => node.highlighted || (node.children && hasHighlightedNodes(node.children)));
}

function deleteSubtree(node) {
  if (!node.children || node.children.length === 0) return;
  node.children.forEach(child => {
    deleteSubtree(child);
    const childIndex = nodes.indexOf(child);
    if (childIndex > -1) nodes.splice(childIndex, 1);
  });
  links = links.filter(link => link.source !== node && link.target !== node);
  node.children = [];
}

function getVisibleNodesAndLinks() {
  const visibleNodes = [];
  const visibleLinks = [];
  const nodeSet = new Set();

  function traverse(node) {
    if (nodeSet.has(node)) return;
    nodeSet.add(node);
    if (!node.isHidden) visibleNodes.push(node);
    if (node.children && !node.isCollapsed) {
      node.children.forEach(child => {
        if (!child.isHidden) {
          visibleLinks.push({ source: node, target: child, id: `${node.id}-${child.id}` });
          traverse(child);
        }
      });
    }
  }

  nodes.forEach(node => {
    if (!node.parent) traverse(node);
  });

  return { visibleNodes, visibleLinks };
}

const svg = d3.select('#canvas')
  .append('svg')
  .attr('width', 2000)
  .attr('height', height)
  .attr('viewBox', `0 0 2000 ${height}`);

const g = svg.append('g');

const drag = d3.drag()
  .filter(event => event.ctrlKey)
  .on('drag', (event) => {
    const currentViewBox = svg.attr('viewBox').split(' ').map(Number);
    const newX = currentViewBox[0] - event.dx;
    const newY = currentViewBox[1] - event.dy;
    svg.attr('viewBox', `${newX} ${newY} ${currentViewBox[2]} ${currentViewBox[3]}`);
  });

svg.call(drag);

const linkGroup = g.append('g').attr('class', 'links');
const nodeGroup = g.append('g').attr('class', 'nodes');

let link = linkGroup.selectAll('path');
let node = nodeGroup.selectAll('.node');

function update(affectedLevel = null) {
  positionNodes(affectedLevel);

  const { visibleNodes, visibleLinks } = getVisibleNodesAndLinks();

  const maxLevel = Math.max(...nodes.map(n => n.level), 0);
  const totalWidth = Math.max(2000, (maxLevel + 1) * columnWidth + 100);
  const maxY = Math.max(...visibleNodes.map(n => n.y), 50);
  const minY = Math.min(...visibleNodes.map(n => n.y), 50);
  const dynamicHeight = Math.max(height, maxY - minY + 100);

  svg.attr('width', totalWidth)
    .attr('height', dynamicHeight)
    .attr('viewBox', `0 ${minY - 50} ${totalWidth} ${dynamicHeight}`);

  link = linkGroup.selectAll('path')
    .data(visibleLinks, d => d.id)
    .join(
      enter => enter.append('path')
        .attr('class', 'link')
        .attr('d', linkGenerator)
        .attr('fill', 'none')
        .style('opacity', 0)
        .transition()
        .duration(200)
        .style('opacity', 1),
      update => update
        .transition()
        .duration(200)
        .attr('d', linkGenerator),
      exit => exit
        .transition()
        .duration(200)
        .style('opacity', 0)
        .remove()
    );

  node = nodeGroup.selectAll('.node')
    .data(visibleNodes, d => d.id)
    .join(
      enter => enter.append('g')
        .attr('class', 'node')
        .attr('transform', d => `translate(${d.x}, ${d.y})`)
        .style('opacity', 0)
        .transition()
        .duration(200)
        .style('opacity', 1),
      update => update
        .transition()
        .duration(200)
        .attr('transform', d => `translate(${d.x}, ${d.y})`),
      exit => exit
        .transition()
        .duration(200)
        .style('opacity', 0)
        .remove()
    )
    .classed('selected', d => d === selectedNode)
    .classed('highlighted', d => d.highlighted || d.containsHighlighted)
    .classed('collapsed', d => d.isCollapsed)
    .on('click', (event, d) => {
      event.stopPropagation();
      selectedNode = d;
      d3.select('#selected-node').text(`선택된 노드: ${d.text}`);
      update();
    })
    .on('contextmenu', (event, d) => {
      event.preventDefault();
      toggleSubtree(d);
    });

  node.selectAll('circle')
    .data(d => [d])
    .join('circle')
    .attr('r', 10)
    .attr('fill', d => {
      if (d === selectedNode) return '#1DA1F2';
      if (d.highlighted || d.containsHighlighted) return '#00FF00';
      return d.children && d.children.length > 0 ? '#666' : '#ccc';
    });

  node.selectAll('text')
    .data(d => [d])
    .join('text')
    .attr('x', 15)
    .attr('dy', '0.35em')
    .text(d => d.text);

  saveData();
}

function showNotification(message) {
  const notification = d3.select('#notification');
  notification.text(message)
    .style('display', 'block')
    .style('opacity', 0)
    .transition()
    .duration(200)
    .style('opacity', 1)
    .on('end', () => {
      notification.transition()
        .delay(1000)
        .duration(200)
        .style('opacity', 0)
        .on('end', () => notification.style('display', 'none'));
    });
}

const searchInput = document.getElementById('search-input');
const notch = document.querySelector('.notch');

const searchCount = document.createElement('span');
searchCount.id = 'search-count';
searchCount.style.marginLeft = '10px';
searchCount.style.color = '#E0E0E0';
searchCount.style.display = 'flex';
searchCount.style.alignItems = 'center';
notch.appendChild(searchCount);

const confirmButton = document.createElement('button');
confirmButton.id = 'confirm-button';
confirmButton.textContent = '확인';
confirmButton.style.marginLeft = '10px';
confirmButton.style.display = 'none';
notch.appendChild(confirmButton);

const moveToNodeButton = document.createElement('button');
moveToNodeButton.id = 'move-to-node-button';
moveToNodeButton.textContent = '노드 표시';
moveToNodeButton.style.marginLeft = '10px';
moveToNodeButton.style.display = 'none';
notch.appendChild(moveToNodeButton);

function updateHighlightedNodes(searchText) {
  nodes.forEach(node => {
    node.highlighted = false;
    node.containsHighlighted = false;
  });

  const path = searchText.trim().toLowerCase().split('-');
  if (path.length > 1) {
    const target = path[path.length - 1];
    const ancestors = path.slice(0, -1);

    function searchInSubtree(node, ancestorIndex) {
      if (ancestorIndex === ancestors.length - 1) {
        if (node.text.toLowerCase() === ancestors[ancestorIndex] && !node.isCollapsed) {
          node.children.forEach(child => {
            if (!child.isHidden) {
              searchForTarget(child, target);
            }
          });
        }
      } else if (node.text.toLowerCase() === ancestors[ancestorIndex] && !node.isCollapsed) {
        node.children.forEach(child => {
          if (!child.isHidden) {
            searchInSubtree(child, ancestorIndex + 1);
          }
        });
      }

      node.children.forEach(child => {
        if (!child.isHidden && !node.isCollapsed) {
          searchInSubtree(child, ancestorIndex);
        }
      });
    }

    function searchForTarget(node, target) {
      if (node.text.toLowerCase() === target && !node.isHidden) {
        node.highlighted = true;
        let parent = node.parent;
        while (parent && (parent.isCollapsed || parent.isHidden)) {
          parent.containsHighlighted = true;
          parent = parent.parent;
        }
      }
      if (!node.isCollapsed) {
        node.children.forEach(child => {
          if (!child.isHidden) {
            searchForTarget(child, target);
          }
        });
      }
    }

    nodes.forEach(node => {
      if (!node.parent) {
        searchInSubtree(node, 0);
      }
    });
  } else {
    nodes.forEach(node => {
      node.highlighted = node.text.toLowerCase().includes(searchText);
      if (node.highlighted) {
        let parent = node.parent;
        while (parent && (parent.isCollapsed || parent.isHidden)) {
          parent.containsHighlighted = true;
          parent = parent.parent;
        }
      }
    });
  }
}

searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    const searchText = searchInput.value.trim().toLowerCase();
    if (searchText) {
      updateHighlightedNodes(searchText);
      const highlightedNodes = nodes.filter(node => node.highlighted);
      if (highlightedNodes.length === 0) {
        showNotification('해당 노드를 찾을 수 없습니다');
        searchCount.textContent = '';
        confirmButton.style.display = 'none';
        moveToNodeButton.style.display = 'none';
      } else {
        searchCount.textContent = `검색된 노드: ${highlightedNodes.length}개`;
        confirmButton.style.display = 'inline';
        moveToNodeButton.style.display = highlightedNodes.length === 1 ? 'inline' : 'none';
        moveToNodeButton.disabled = highlightedNodes.length !== 1;
      }
      update();
      searchInput.value = '';
    }
  }
});

confirmButton.addEventListener('click', () => {
  nodes.forEach(node => {
    node.highlighted = false;
    node.containsHighlighted = false;
  });
  searchCount.textContent = '';
  confirmButton.style.display = 'none';
  moveToNodeButton.style.display = 'none';
  update();
});

moveToNodeButton.addEventListener('click', () => {
  const highlightedNodes = nodes.filter(node => node.highlighted);
  highlightedNodes.forEach(highlightedNode => {
    let node = highlightedNode;
    while (node.parent && node.parent.isCollapsed) {
      node.parent.isCollapsed = false;
      node.parent.children.forEach(child => child.isHidden = false);
      node = node.parent;
    }
  });
  if (highlightedNodes.length > 0) {
    update(highlightedNodes[0].level);
  }
});

d3.select('#view-all-button').on('click', () => {
  update();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    selectedNode = null;
    d3.select('#selected-node').text('');
    update();
  } else if (event.key === 'Delete' && selectedNode) {
    const selectedLevel = selectedNode.level;
    const parent = selectedNode.parent;
    deleteSubtree(selectedNode);
    const selectedIndex = nodes.indexOf(selectedNode);
    if (selectedIndex > -1) {
      nodes.splice(selectedIndex, 1);
    }
    links = links.filter(link => link.source !== selectedNode && link.target !== selectedNode);
    if (parent) {
      parent.children = parent.children.filter(child => child !== selectedNode);
    }
    selectedNode = null;
    d3.select('#selected-node').text('');
    levelGroupsCache = null;
    nodeHeightsCache.clear();
    update(parent ? parent.level : selectedLevel);
  }
});

const keywordInput = document.getElementById('keyword-input');
keywordInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && keywordInput.value.trim()) {
    const newNodeLevel = selectedNode ? selectedNode.level + 1 : 0;
    const baseY = selectedNode ? selectedNode.y : 50;
    const childCount = selectedNode ? selectedNode.children.length : nodes.filter(n => n.level === 0).length;
    const newNode = {
      id: nodes.length,
      text: keywordInput.value.trim(),
      level: newNodeLevel,
      parent: selectedNode,
      children: [],
      isHidden: false,
      isCollapsed: false,
      containsHighlighted: false,
      x: newNodeLevel * columnWidth + columnWidth / 2,
      y: baseY + (childCount * nodeSpacing)
    };
    if (selectedNode) {
      selectedNode.isCollapsed = false;
      selectedNode.children.forEach(child => child.isHidden = false);
      selectedNode.children.push(newNode);
      links.push({ source: selectedNode, target: newNode, id: `${selectedNode.id}-${newNode.id}` });
    }
    nodes.push(newNode);
    levelGroupsCache = null;
    nodeHeightsCache.clear();
    update(newNodeLevel);
    keywordInput.value = '';
  }
});

d3.select('#reset-button').on('click', () => {
  nodes = [];
  links = [];
  selectedNode = null;
  localStorage.removeItem('keywordVisualizerData');
  d3.select('#selected-node').text('');
  nodeGroup.selectAll('.node').remove();
  linkGroup.selectAll('path').remove();
  svg.attr('width', 2000);
  svg.attr('height', height);
  svg.attr('viewBox', `0 0 2000 ${height}`);
  levelGroupsCache = null;
  nodeHeightsCache.clear();
  update();
});

loadData();
update();