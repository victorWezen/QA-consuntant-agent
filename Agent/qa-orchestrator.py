#!/usr/bin/env python3
"""
QA Consultant Agent - Orchestrator Agent

A specialized QA Lead agent that orchestrates multiple specialized QA skills
for bug analysis, test generation, coverage optimization, and regression planning.

Based on configuration in Agent/qa-consutant.md
"""

import sys
import re
import os
from pathlib import Path

# Skills directory
SKILLS_DIR = Path("/home/wezen/Documentos/QA-Consultant-Agent/skills")
CONFIG_FILE = Path("/home/wezen/Documentos/QA-Consultant-Agent/Agent/qa-consutant.md")


def load_skills():
    """Load all skills from the skills directory."""
    skills = {}
    if not SKILLS_DIR.exists():
        return skills
    
    for entry in sorted(SKILLS_DIR.iterdir()):
        if entry.is_dir() and (entry / "SKILL.md").exists():
            skill_name = entry.name
            skill_md = (entry / "SKILL.md").read_text()
            
            # Parse name and description from SKILL.md
            name_match = re.search(r'name:\s*(\S+)', skill_md)
            desc_match = re.search(r'description:\s*(.+?)(?:\n|$)', skill_md, re.DOTALL)
            
            skills[skill_name] = {
                "name": name_match.group(1) if name_match else skill_name,
                "description": desc_match.group(1).strip() if desc_match else "No description",
            }
    return skills


def load_config():
    """Load and parse the agent configuration from qa-consutant.md."""
    if not CONFIG_FILE.exists():
        return {}
    
    content = CONFIG_FILE.read_text()
    
    # Extract triggers mapped to skill names
    triggers = {
        "bug_issue": [],
        "test_scenario": [],
        "test_execution": [],
        "feature_change": [],
        "general_qa": [],
        "motosafe": []
    }
    
    # Direct mapping from qa-consutant.md trigger sections to skill names
    # This is extracted from the **Triggers:** lines in the markdown
    trigger_mapping = {
        "bug_issue": ["root-cause-analysis", "bug-reporting"],
        "test_scenario": ["edge-case-generation", "test-case-creation", "maestro-automation"],
        "test_execution": ["root-cause-analysis", "test-coverage-optimization", "test-reports"],
        "feature_change": ["regression-analysis", "test-coverage-optimization", "maestro-automation"],
        "general_qa": ["exploratory-testing", "test-coverage-optimization", "test-planning"],
        "motosafe": ["motosafe-log-analyzer"]
    }
    
    return {
        "trigger_mapping": trigger_mapping,
        "skills_table": {}  # Would be parsed from table if needed
    }


def classify_input(user_input):
    """Classify user input into categories based on keyword matching."""
    classifications = {}
    input_lower = user_input.lower()
    
    # Bug/Issue reports - check for bug/report related keywords
    if any(kw in input_lower for kw in ["bug", "report", "issue", "defect", "crash", "failure"]):
        classifications["bug_issue"] = True
    
    # Test scenarios - check for test/case/scenario keywords
    if any(kw in input_lower for kw in ["test case", "scenario", "verify", "check that"]):
        classifications["test_scenario"] = True
    
    # Test execution reports - check for execution/report keywords
    if any(kw in input_lower for kw in ["execution", "test result", "report", "coverage", "analysis"]):
        classifications["test_execution"] = True
    
    # Feature changes - check for feature/change/release keywords
    if any(kw in input_lower for kw in ["feature", "change", "release", "new", "module", "component"]):
        classifications["feature_change"] = True
    
    # General QA strategy - check for strategy/planning keywords
    if any(kw in input_lower for kw in ["strategy", "plan", "charter", "exploratory", "optimization"]):
        classifications["general_qa"] = True
    
    # MotoSafe/DimoSafe context
    if any(kw in input_lower for kw in ["motosafe", "dimoSafe", "moto", "business log"]):
        classifications["motosafe"] = True
    
    return classifications


def get_relevant_skills(classifications):
    """Get the skills relevant to the classified input."""
    relevant = {}
    mapping = {
        "bug_issue": ["root-cause-analysis", "bug-reporting"],
        "test_scenario": ["edge-case-generation", "test-case-creation", "maestro-automation"],
        "test_execution": ["root-cause-analysis", "test-coverage-optimization", "test-reports"],
        "feature_change": ["regression-analysis", "test-coverage-optimization", "maestro-automation"],
        "general_qa": ["exploratory-testing", "test-coverage-optimization", "test-planning"],
        "motosafe": ["motosafe-log-analyzer"]
    }
    
    for category, is_match in classifications.items():
        if not is_match:
            continue
        
        for skill_name in mapping.get(category, []):
            if skill_name not in relevant:
                relevant[skill_name] = {"category": category}
    
    # If no skills matched, default to test-coverage-optimization
    if not relevant and "test-coverage-optimization" in globals().get("_skills_loaded", {}):
        relevant["test-coverage-optimization"] = {"category": "general_qa"}
    
    return relevant


def execute_skill(skill_name, user_input):
    """Execute a skill with the given input."""
    skill_path = SKILLS_DIR / skill_name
    skill_md = skill_path / "SKILL.md"
    
    if not skill_md.exists():
        return {
            "skill": skill_name,
            "description": "Skill not found",
            "output_path": None,
            "input": user_input or "no input"
        }
    
    # Read skill configuration
    content = skill_md.read_text()
    name_match = re.search(r'name:\s*(\S+)', content)
    desc_match = re.search(r'description:\s*(.+?)(?:\n|$)', content, re.DOTALL)
    
    skill_name_actual = name_match.group(1) if name_match else skill_name
    description = desc_match.group(1).strip() if desc_match else "No description"
    
    # Determine output directory from SKILL.md persistence rules
    output_path = None
    persistence_match = re.search(r'FILE PERSISTENCE.*?FILENAME:\s*(.+?)(?:\n|$)', content, re.DOTALL)
    
    if persistence_match:
        filename_line = persistence_match.group(1)
        # Extract filename template
        fn_match = re.search(r'`([^`]+)`', filename_line)
        if fn_match:
            filename = fn_match.group(1)
            # Determine base path based on skill type
            skill_key = skill_name
            if skill_key == "bug-reporting":
                base_path = "/home/jvwezen/Documents/AI-QA-Tools/Logs/3-reports"
            elif skill_key in ["test-case-creation", "edge-case-generation"]:
                base_path = "/home/jvwezen/Documents/AI-QA-Tools/test-cases"
            elif skill_key == "test-reports":
                base_path = "/home/jvwezen/Documents/AI-QA-Tools/Reports"
            else:
                base_path = "/home/jvwezen/Documents/AI-QA-Tools/Output"
            
            # Ensure output directory exists
            os.makedirs(base_path, exist_ok=True)
            
            # Substitute template variables
            if user_input:
                filename = filename.replace("[JiraKey]", user_input[:50])
                filename = filename.replace("[FeatureName]", user_input[:50])
                filename = filename.replace("[Feature]", user_input[:50])
                filename = filename.replace("[Timestamp]", str(os.times()))
            else:
                filename = filename.replace("[JiraKey]", "unknown")
                filename = filename.replace("[FeatureName]", "unknown")
                filename = filename.replace("[Feature]", "unknown")
                filename = filename.replace("[Timestamp]", str(os.times()))
            
            output_path = os.path.join(base_path, filename)
    
    return {
        "skill": skill_name_actual,
        "description": description,
        "output_path": output_path,
        "input": user_input or "no input"
    }


def orchestrate_agent(user_input):
    """Main orchestration function for the QA Consultant Agent."""
    
    # Load skills
    skills = load_skills()
    
    if not skills:
        return {"error": "No skills found in skills directory", "input": user_input}
    
    # Classify user input
    classifications = classify_input(user_input)
    
    # Get relevant skills
    relevant_skills = get_relevant_skills(classifications)
    
    # Build response
    response = {
        "input": user_input,
        "classifications": list(classifications.keys()),
        "selected_skills": [],
        "execution_plan": [],
        "output_files": []
    }
    
    # Plan skill execution
    for skill_key, skill_info in relevant_skills.items():
        execution = execute_skill(skill_key, user_input)
        
        response["selected_skills"].append({
            "name": skills[skill_key]["name"],
            "category": skill_info["category"],
            "purpose": skills[skill_key]["description"][:80] + "..."
        })
        
        response["execution_plan"].append({
            "skill": execution["skill"],
            "description": execution["description"][:100] + "..." if len(execution["description"]) > 100 else execution["description"],
            "output": execution["output_path"]
        })
        
        if execution["output_path"]:
            response["output_files"].append(execution["output_path"])
    
    # If no skills matched specifically, add a default
    if not response["selected_skills"] and "test-coverage-optimization" in skills:
        response["selected_skills"].append({
            "name": skills["test-coverage-optimization"]["name"],
            "category": "general_qa",
            "purpose": "Test coverage and gap analysis"
        })
        response["execution_plan"].append({
            "skill": "test-coverage-optimization",
            "description": "Analyze test coverage and identify gaps",
            "output": "/home/jvwezen/Documents/AI-QA-Tools/test-cases/coverage-analysis.md"
        })
        response["output_files"] = ["/home/jvwezen/Documents/AI-QA-Tools/test-cases/coverage-analysis.md"]
    
    return response


def main():
    """Main entry point for the QA Consultant Agent."""
    
    print("=" * 70)
    print("QA CONSULTANT AGENT - Orchestrator")
    print("=" * 70)
    print()
    
    # Get user input
    if len(sys.argv) > 1:
        user_input = " ".join(sys.argv[1:])
    else:
        user_input = input("Enter QA request: ").strip()
    
    if not user_input:
        print("❌ No input provided. Please provide a QA request.")
        sys.exit(1)
    
    print(f"\n📝 Request: {user_input}")
    print("-" * 70)
    
    # Orchestrate
    result = orchestrate_agent(user_input)
    
    # Display classifications
    print(f"\n🔍 Classifications: {', '.join(result['classifications']) if result['classifications'] else 'None detected'}")
    print()
    
    # Display selected skills
    print(f"🛠 Selected Skills: {len(result['selected_skills'])}")
    for skill in result["selected_skills"]:
        print(f"  - {skill['name']} ({skill['category']})")
    print()
    
    # Display execution plan
    print(f"▶️ Execution Plan:")
    for i, step in enumerate(result["execution_plan"], 1):
        print(f"  {i}. {step['skill']}: {step['description']}")
        if step["output"]:
            print(f"     📁 Output: {step['output']}")
    print()
    
    # Display output files
    if result["output_files"]:
        print(f"💾 Output files will be saved to:")
        for f in result["output_files"]:
            print(f"   • {f}")
    else:
        print("⚠️ No specific output file locations determined.")
    
    print()
    print("=" * 70)
    print("QA Consultant Agent - Orchestration Complete")
    print("=" * 70)
    
    return result


if __name__ == "__main__":
    main()